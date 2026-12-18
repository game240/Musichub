package com.musichub.backend.domain.lyrics

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileDto
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileService
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.music.UpdateMusicMetadataRequest
import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.global.exception.RateLimitExceededException
import com.musichub.backend.global.ratelimit.RateLimitQuotaStatus
import com.musichub.backend.global.ratelimit.RateLimiterService
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionOperations
import java.io.File
import java.nio.file.Files
import java.time.Duration
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore

enum class LyricsFetchMode {
    ORIGINAL
}

enum class LyricsApplyStrategy {
    AUTO_IF_EMPTY,
    PREVIEW_ONLY
}

enum class LyricsFetchStage {
    QUEUED,
    SEARCHING_DB,
    NORMALIZING_QUERY,
    PREPARING_AUDIO,
    ALIGNING_TIMELINE,
    SAVING,
    COMPLETED,
    FAILED
}

enum class LyricsFetchStrategy {
    AUTO,
    AI_AUDIO_ONLY
}

enum class LyricsFetchSource {
    LRCLIB,
    LRCLIB_AI_NORMALIZED,
    LRCLIB_AUDIO_IDENTIFIED,
    AI_AUDIO
}

enum class LyricsStepStatus {
    PENDING,
    ACTIVE,
    DONE,
    SKIPPED,
    FAILED
}

data class LyricsAutoFetchRequest(
    val title: String? = null,
    val artist: String? = null,
    val mode: LyricsFetchMode = LyricsFetchMode.ORIGINAL,
    val applyStrategy: LyricsApplyStrategy = LyricsApplyStrategy.AUTO_IF_EMPTY,
    val strategy: LyricsFetchStrategy = LyricsFetchStrategy.AUTO
)

data class LyricsJobStepLog(
    val stage: LyricsFetchStage,
    val label: String,
    val detail: String? = null,
    val status: LyricsStepStatus,
    val updatedAt: Instant = Instant.now()
)

data class LyricsQuotaResponse(
    val remaining: Long,
    val limit: Long,
    val resetAfterSeconds: Long
)

data class LyricsFetchJobResponse(
    val jobId: String,
    val musicFileId: Long,
    val mode: LyricsFetchMode,
    val strategy: LyricsFetchStrategy = LyricsFetchStrategy.AUTO,
    val status: LyricsFetchStage,
    val source: LyricsFetchSource? = null,
    val hadExistingLyrics: Boolean = false,
    val autoApplied: Boolean = false,
    val previewLyrics: String? = null,
    val steps: List<LyricsJobStepLog> = emptyList(),
    val musicFile: MusicFileDto? = null,
    val errorMessage: String? = null
)

internal class LyricsJobRecord(
    val jobId: String,
    val userId: Long,
    val musicFileId: Long,
    val storageKey: String,
    val fileName: String,
    val initialTitle: String?,
    val initialArtist: String?,
    val album: String?,
    val durationMs: Long?,
    val hadExistingLyrics: Boolean,
    val mode: LyricsFetchMode,
    val applyStrategy: LyricsApplyStrategy,
    val strategy: LyricsFetchStrategy = LyricsFetchStrategy.AUTO,
    @Volatile var status: LyricsFetchStage = LyricsFetchStage.QUEUED,
    @Volatile var resumeFromStage: LyricsFetchStage = if (strategy == LyricsFetchStrategy.AI_AUDIO_ONLY) {
        LyricsFetchStage.PREPARING_AUDIO
    } else {
        LyricsFetchStage.SEARCHING_DB
    },
    @Volatile var source: LyricsFetchSource? = null,
    @Volatile var autoApplied: Boolean = false,
    @Volatile var previewLyrics: String? = null,
    @Volatile var musicFile: MusicFileDto? = null,
    @Volatile var errorMessage: String? = null,
    @Volatile var cleanedQueries: List<LyricsSearchQuery>? = null,
    @Volatile var verifiedPlainLyrics: String? = null,
    @Volatile var resolvedSource: LyricsFetchSource? = null,
    @Volatile var effectiveQuery: LyricsSearchQuery? = null,
    @Volatile var audioSongIdentified: Boolean = false,
    @Volatile var audioWorkDir: File? = null,
    @Volatile var audioSourceFile: File? = null,
    @Volatile var preparedChunks: ChunkedAudioResult? = null,
    @Volatile var usingCompactRetryChunks: Boolean = false,
    val triedQueryKeys: MutableSet<String> = ConcurrentHashMap.newKeySet(),
    val alignmentObservationsByChunk: ConcurrentHashMap<Int, List<ChunkAlignmentObservation>> = ConcurrentHashMap(),
    val transcriptionObservationsByChunk: ConcurrentHashMap<Int, List<ChunkTranscriptionObservation>> = ConcurrentHashMap(),
    val steps: MutableList<LyricsJobStepLog> = mutableListOf(
        LyricsJobStepLog(LyricsFetchStage.SEARCHING_DB, "가사 데이터베이스 검색", null, LyricsStepStatus.PENDING),
        LyricsJobStepLog(LyricsFetchStage.NORMALIZING_QUERY, "제목 및 아티스트 표기 보정", null, LyricsStepStatus.PENDING),
        LyricsJobStepLog(LyricsFetchStage.PREPARING_AUDIO, "음원 분석 준비", null, LyricsStepStatus.PENDING),
        LyricsJobStepLog(LyricsFetchStage.ALIGNING_TIMELINE, "가사 싱크 맞추기", null, LyricsStepStatus.PENDING),
        LyricsJobStepLog(LyricsFetchStage.SAVING, "가사 저장", null, LyricsStepStatus.PENDING)
    )
) {
    companion object {
        private val STAGE_ORDER = listOf(
            LyricsFetchStage.SEARCHING_DB,
            LyricsFetchStage.NORMALIZING_QUERY,
            LyricsFetchStage.PREPARING_AUDIO,
            LyricsFetchStage.ALIGNING_TIMELINE,
            LyricsFetchStage.SAVING
        )
    }

    @Synchronized
    fun updateStep(stage: LyricsFetchStage, status: LyricsStepStatus, detail: String? = null) {
        val idx = steps.indexOfFirst { it.stage == stage }
        if (idx >= 0) {
            steps[idx] = steps[idx].copy(
                status = status,
                detail = detail ?: steps[idx].detail,
                updatedAt = Instant.now()
            )
        }
    }

    @Synchronized
    fun prepareForRetry(): LyricsFetchStage {
        if (status != LyricsFetchStage.FAILED) {
            throw IllegalStateException("실패한 작업만 재시도할 수 있습니다.")
        }
        val defaultStage = if (strategy == LyricsFetchStrategy.AI_AUDIO_ONLY) {
            LyricsFetchStage.PREPARING_AUDIO
        } else {
            LyricsFetchStage.SEARCHING_DB
        }
        val targetStage = if (resumeFromStage in STAGE_ORDER) resumeFromStage else defaultStage
        val targetIdx = STAGE_ORDER.indexOf(targetStage)
        errorMessage = null
        status = targetStage
        for (i in steps.indices) {
            val stepStageIdx = STAGE_ORDER.indexOf(steps[i].stage)
            if (stepStageIdx == targetIdx) {
                steps[i] = steps[i].copy(
                    status = LyricsStepStatus.ACTIVE,
                    detail = "중단된 단계부터 다시 시도하고 있습니다.",
                    updatedAt = Instant.now()
                )
            } else if (stepStageIdx > targetIdx) {
                steps[i] = steps[i].copy(
                    status = LyricsStepStatus.PENDING,
                    detail = null,
                    updatedAt = Instant.now()
                )
            }
        }
        return targetStage
    }

    @Synchronized
    fun cleanupWorkDir() {
        audioWorkDir?.deleteRecursively()
        audioWorkDir = null
        audioSourceFile = null
        preparedChunks = null
    }

    @Synchronized
    fun toResponse(): LyricsFetchJobResponse = LyricsFetchJobResponse(
        jobId = jobId,
        musicFileId = musicFileId,
        mode = mode,
        strategy = strategy,
        status = status,
        source = source,
        hadExistingLyrics = hadExistingLyrics,
        autoApplied = autoApplied,
        previewLyrics = previewLyrics,
        steps = steps.toList(),
        musicFile = musicFile,
        errorMessage = errorMessage
    )
}

@Service
class LyricsAutoFetchService(
    private val musicFileRepository: MusicFileRepository,
    private val musicFileService: MusicFileService,
    private val storageService: StorageService,
    private val lyricsQueryCleaner: LyricsQueryCleaner,
    private val lrclibClient: LrclibClient,
    private val geminiLyricsClient: GeminiLyricsClient,
    private val audioChunker: AudioChunker,
    private val lrcPostProcessor: LrcPostProcessor,
    private val rateLimiterService: RateLimiterService,
    private val transactionOperations: TransactionOperations,
    @Value("\${musichub.lyrics.rate-limit-max-requests:15}") private val rateLimitMaxRequests: Long = 15L,
    @Value("\${musichub.lyrics.rate-limit-window-minutes:10}") private val rateLimitWindowMinutes: Long = 10L,
    @Value("\${musichub.ai.gemini.max-validation-retries:1}") private val maxValidationRetries: Int = 1
) {
    private val logger = LoggerFactory.getLogger(javaClass)
    private val executor = Executors.newFixedThreadPool(3)
    private val audioConcurrencyLimiter = Semaphore(3)

    private val jobs: Cache<String, LyricsJobRecord> = Caffeine.newBuilder()
        .expireAfterWrite(Duration.ofMinutes(20))
        .maximumSize(2000)
        .removalListener<String, LyricsJobRecord> { _, value, _ ->
            value?.cleanupWorkDir()
        }
        .build()

    private val activeJobByTrack = ConcurrentHashMap<Long, String>()

    fun getQuota(userId: Long): LyricsQuotaResponse {
        val status = rateLimiterService.getQuotaStatus(
            key = rateLimitKey(userId),
            maxRequests = rateLimitMaxRequests,
            window = Duration.ofMinutes(rateLimitWindowMinutes)
        )
        return status.toResponse()
    }

    fun getActiveJob(userId: Long, musicFileId: Long): LyricsFetchJobResponse? {
        val jobId = activeJobByTrack[musicFileId] ?: return null
        val record = jobs.getIfPresent(jobId)
        if (record == null || record.userId != userId) {
            return null
        }
        return record.toResponse()
    }

    fun getJobStatus(userId: Long, jobId: String): LyricsFetchJobResponse {
        val record = jobs.getIfPresent(jobId)
            ?: throw NoSuchElementException("가사 생성 작업을 찾을 수 없습니다.")
        if (record.userId != userId) {
            throw org.springframework.security.access.AccessDeniedException("해당 작업에 접근할 수 없습니다.")
        }
        return record.toResponse()
    }

    fun startAutoFetch(
        userId: Long,
        musicFileId: Long,
        request: LyricsAutoFetchRequest
    ): LyricsFetchJobResponse {
        val musicFile = musicFileRepository.findByIdAndUserId(musicFileId, userId)
            .filter { it.status == MusicFileStatus.ACTIVE }
            .orElseThrow { NoSuchElementException("음악 파일을 찾을 수 없습니다.") }

        // Return existing running job if already in progress for this track
        val existingJobId = activeJobByTrack[musicFileId]
        val existingRecord = existingJobId?.let { jobs.getIfPresent(it) }
        if (existingRecord != null &&
            existingRecord.userId == userId &&
            existingRecord.status != LyricsFetchStage.COMPLETED &&
            existingRecord.status != LyricsFetchStage.FAILED
        ) {
            return existingRecord.toResponse()
        }

        val acquire = rateLimiterService.tryAcquireWithStatus(
            key = rateLimitKey(userId),
            maxRequests = rateLimitMaxRequests,
            window = Duration.ofMinutes(rateLimitWindowMinutes)
        )
        if (!acquire.allowed) {
            throw RateLimitExceededException(
                message = "가사 가져오기 요청 한도에 도달했습니다. ${acquire.quota.resetAfterSeconds}초 후 다시 시도해 주세요.",
                retryAfterSeconds = acquire.quota.resetAfterSeconds
            )
        }

        val effectiveTitle = request.title?.trim()?.takeIf { it.isNotEmpty() } ?: musicFile.title
        val effectiveArtist = request.artist?.trim()?.takeIf { it.isNotEmpty() } ?: musicFile.artist

        val jobId = UUID.randomUUID().toString()
        val record = LyricsJobRecord(
            jobId = jobId,
            userId = userId,
            musicFileId = musicFile.id,
            storageKey = musicFile.storageKey,
            fileName = musicFile.fileName,
            initialTitle = effectiveTitle,
            initialArtist = effectiveArtist,
            album = musicFile.album,
            durationMs = musicFile.durationMs,
            hadExistingLyrics = !musicFile.lyrics.isNullOrBlank(),
            mode = request.mode,
            applyStrategy = request.applyStrategy,
            strategy = request.strategy
        )

        jobs.put(jobId, record)
        activeJobByTrack[musicFileId] = jobId

        CompletableFuture.runAsync({
            executeJob(record)
        }, executor)

        return record.toResponse()
    }

    fun retryJob(userId: Long, jobId: String): LyricsFetchJobResponse {
        val record = jobs.getIfPresent(jobId)
            ?: throw NoSuchElementException("재시도할 가사 작업을 찾을 수 없습니다.")
        if (record.userId != userId) {
            throw org.springframework.security.access.AccessDeniedException("해당 작업에 접근할 수 없습니다.")
        }

        val existingActiveId = activeJobByTrack[record.musicFileId]
        if (existingActiveId != null && existingActiveId != record.jobId) {
            val activeRecord = jobs.getIfPresent(existingActiveId)
            if (activeRecord != null &&
                activeRecord.status != LyricsFetchStage.COMPLETED &&
                activeRecord.status != LyricsFetchStage.FAILED
            ) {
                throw IllegalStateException("해당 곡의 다른 가사 작업이 이미 진행 중입니다.")
            }
        }

        record.prepareForRetry()
        activeJobByTrack[record.musicFileId] = record.jobId

        CompletableFuture.runAsync({
            executeJob(record)
        }, executor)

        return record.toResponse()
    }

    fun applyJobResult(userId: Long, jobId: String): LyricsFetchJobResponse {
        val record = jobs.getIfPresent(jobId)
            ?: throw NoSuchElementException("가사 생성 작업을 찾을 수 없습니다.")
        if (record.userId != userId) {
            throw org.springframework.security.access.AccessDeniedException("해당 작업에 접근할 수 없습니다.")
        }
        if (record.status != LyricsFetchStage.COMPLETED || record.previewLyrics.isNullOrBlank()) {
            throw IllegalStateException("적용할 수 있는 완료된 가사 결과가 없습니다.")
        }

        val updatedDto = commitLyricsToTrack(userId, record.musicFileId, record.previewLyrics!!)
        record.musicFile = updatedDto
        record.autoApplied = true
        return record.toResponse()
    }

    internal fun executeJob(record: LyricsJobRecord) {
        try {
            val startStageIndex = stageOrderIndex(record.resumeFromStage)
            val cleanedQueries = record.cleanedQueries ?: lyricsQueryCleaner.buildCandidates(
                rawTitle = record.initialTitle,
                rawArtist = record.initialArtist,
                fileName = record.fileName
            ).also { record.cleanedQueries = it }

            val primaryQuery = cleanedQueries.firstOrNull() ?: LyricsSearchQuery(
                artist = record.initialArtist?.trim()?.takeIf { it.isNotEmpty() },
                title = record.initialTitle?.trim()?.takeIf { it.isNotEmpty() } ?: record.fileName
            )

            if (record.strategy == LyricsFetchStrategy.AUTO && cleanedQueries.isEmpty()) {
                failJob(record, LyricsFetchStage.SEARCHING_DB, "곡 제목이나 파일명이 비어 있어 가사를 검색할 수 없습니다.")
                return
            }

            if (record.strategy == LyricsFetchStrategy.AI_AUDIO_ONLY) {
                record.updateStep(LyricsFetchStage.SEARCHING_DB, LyricsStepStatus.SKIPPED, "AI 음원 직접 분석 모드입니다.")
                record.updateStep(LyricsFetchStage.NORMALIZING_QUERY, LyricsStepStatus.SKIPPED, "가사 데이터베이스 검색을 건너뜁니다.")
                record.verifiedPlainLyrics = null
                record.audioSongIdentified = true
                if (startStageIndex < stageOrderIndex(LyricsFetchStage.PREPARING_AUDIO)) {
                    record.resumeFromStage = LyricsFetchStage.PREPARING_AUDIO
                }
            }

            // Pass 1: Direct LRCLIB lookup
            if (record.strategy == LyricsFetchStrategy.AUTO && startStageIndex <= stageOrderIndex(LyricsFetchStage.SEARCHING_DB)) {
                record.resumeFromStage = LyricsFetchStage.SEARCHING_DB
                record.status = LyricsFetchStage.SEARCHING_DB
                record.updateStep(LyricsFetchStage.SEARCHING_DB, LyricsStepStatus.ACTIVE, "등록된 곡 정보로 싱크 가사를 찾고 있습니다.")
                recordTriedQueries(record, cleanedQueries)
                val pass1 = lrclibClient.findBestMatch(cleanedQueries, record.album, record.durationMs)

                if (pass1 != null && !pass1.syncedLyrics.isNullOrBlank() && !pass1.durationMismatched) {
                    val matchedName = listOfNotNull(pass1.record.artistName, pass1.record.trackName).joinToString(" - ")
                    record.updateStep(LyricsFetchStage.SEARCHING_DB, LyricsStepStatus.DONE, "싱크가 포함된 가사를 찾았습니다 ($matchedName).")
                    record.updateStep(LyricsFetchStage.NORMALIZING_QUERY, LyricsStepStatus.SKIPPED, "1차 검색에서 바로 찾았습니다.")
                    record.updateStep(LyricsFetchStage.PREPARING_AUDIO, LyricsStepStatus.SKIPPED, "가져온 싱크 정보를 그대로 사용합니다.")
                    record.updateStep(LyricsFetchStage.ALIGNING_TIMELINE, LyricsStepStatus.SKIPPED, "가져온 싱크 정보를 그대로 사용합니다.")
                    record.source = LyricsFetchSource.LRCLIB
                    record.previewLyrics = pass1.syncedLyrics
                    record.resumeFromStage = LyricsFetchStage.SAVING
                    finalizeSuccess(record, pass1.syncedLyrics)
                    return
                }

                record.verifiedPlainLyrics = pass1?.plainLyrics
                record.resolvedSource = if (pass1?.plainLyrics != null) LyricsFetchSource.LRCLIB else null

                if (pass1?.plainLyrics != null) {
                    val reason = if (pass1.durationMismatched) "곡 길이가 달라 싱크 재조정이 필요합니다" else "싱크 없는 일반 가사를 찾았습니다"
                    record.updateStep(LyricsFetchStage.SEARCHING_DB, LyricsStepStatus.DONE, "$reason — 원문 가사를 확보했습니다.")
                    record.updateStep(LyricsFetchStage.NORMALIZING_QUERY, LyricsStepStatus.SKIPPED, "원문 가사를 이미 확보했습니다.")
                    record.resumeFromStage = LyricsFetchStage.PREPARING_AUDIO
                } else {
                    record.updateStep(LyricsFetchStage.SEARCHING_DB, LyricsStepStatus.DONE, "1차 검색에서 일치하는 가사를 찾지 못했습니다.")
                    record.resumeFromStage = LyricsFetchStage.NORMALIZING_QUERY
                }
            }

            // Pass 2: Gemini query normalization -> LRCLIB re-lookup
            if (record.strategy == LyricsFetchStrategy.AUTO &&
                startStageIndex <= stageOrderIndex(LyricsFetchStage.NORMALIZING_QUERY) &&
                record.verifiedPlainLyrics == null
            ) {
                record.resumeFromStage = LyricsFetchStage.NORMALIZING_QUERY
                record.status = LyricsFetchStage.NORMALIZING_QUERY
                record.updateStep(LyricsFetchStage.NORMALIZING_QUERY, LyricsStepStatus.ACTIVE, "원어 및 영문 표기 후보를 추론하고 있습니다.")

                if (!geminiLyricsClient.isConfigured()) {
                    failJob(record, LyricsFetchStage.NORMALIZING_QUERY, "가사 데이터베이스에서 찾지 못했고 AI 가사 기능이 아직 설정되지 않았습니다.")
                    return
                }

                val aiQueries = try {
                    geminiLyricsClient.normalizeSearchQueries(primaryQuery.title, primaryQuery.artist)
                } catch (e: Exception) {
                    logger.warn("Pass 2 query normalization failed: {}", e.message)
                    emptyList()
                }

                val pass2 = if (aiQueries.isNotEmpty()) {
                    recordTriedQueries(record, aiQueries)
                    lrclibClient.findBestMatch(aiQueries, record.album, record.durationMs)
                } else {
                    null
                }

                if (pass2 != null && !pass2.syncedLyrics.isNullOrBlank() && !pass2.durationMismatched) {
                    val matchedName = listOfNotNull(pass2.record.artistName, pass2.record.trackName).joinToString(" - ")
                    record.updateStep(LyricsFetchStage.NORMALIZING_QUERY, LyricsStepStatus.DONE, "표기 보정으로 싱크 가사를 찾았습니다 ($matchedName).")
                    record.updateStep(LyricsFetchStage.PREPARING_AUDIO, LyricsStepStatus.SKIPPED, "가져온 싱크 정보를 그대로 사용합니다.")
                    record.updateStep(LyricsFetchStage.ALIGNING_TIMELINE, LyricsStepStatus.SKIPPED, "가져온 싱크 정보를 그대로 사용합니다.")
                    record.source = LyricsFetchSource.LRCLIB_AI_NORMALIZED
                    record.previewLyrics = pass2.syncedLyrics
                    record.resumeFromStage = LyricsFetchStage.SAVING
                    finalizeSuccess(record, pass2.syncedLyrics)
                    return
                }

                if (pass2?.plainLyrics != null) {
                    record.verifiedPlainLyrics = pass2.plainLyrics
                    record.resolvedSource = LyricsFetchSource.LRCLIB_AI_NORMALIZED
                    record.updateStep(LyricsFetchStage.NORMALIZING_QUERY, LyricsStepStatus.DONE, "표기 보정으로 원문 가사를 찾았습니다. 음원에 맞춰 싱크를 생성합니다.")
                } else {
                    val triedLabels = aiQueries.take(2).joinToString(", ") {
                        listOfNotNull(it.artist, it.title).joinToString(" - ")
                    }
                    val detail = if (triedLabels.isNotBlank()) {
                        "추가 표기($triedLabels)로도 찾지 못해 음원 분석으로 넘어갑니다."
                    } else {
                        "추가 표기에서도 찾지 못해 음원 분석으로 넘어갑니다."
                    }
                    record.updateStep(LyricsFetchStage.NORMALIZING_QUERY, LyricsStepStatus.DONE, detail)
                }
                record.resumeFromStage = LyricsFetchStage.PREPARING_AUDIO
            }

            // Pass 3 + Saving
            if (startStageIndex <= stageOrderIndex(LyricsFetchStage.ALIGNING_TIMELINE)) {
                if (!geminiLyricsClient.isConfigured()) {
                    val missingStage = if (stageOrderIndex(record.resumeFromStage) <= stageOrderIndex(LyricsFetchStage.PREPARING_AUDIO)) {
                        LyricsFetchStage.PREPARING_AUDIO
                    } else {
                        LyricsFetchStage.ALIGNING_TIMELINE
                    }
                    failJob(record, missingStage, "AI 가사 기능이 아직 설정되지 않아 음원 분석을 진행할 수 없습니다.")
                    return
                }

                val finalLrc = runAudioPassWithConcurrencyGuard(record, primaryQuery, startStageIndex)
                record.source = record.resolvedSource ?: LyricsFetchSource.AI_AUDIO
                record.previewLyrics = finalLrc
                record.resumeFromStage = LyricsFetchStage.SAVING
            }

            val lyricsToSave = record.previewLyrics
                ?: throw IllegalStateException("저장할 가사 결과가 비어 있습니다.")
            finalizeSuccess(record, lyricsToSave)
        } catch (e: Exception) {
            logger.error("Lyrics auto-fetch failed for job {} (track {}): {}", record.jobId, record.musicFileId, e.message, e)
            val failedStage = if (record.status == LyricsFetchStage.QUEUED) LyricsFetchStage.SEARCHING_DB else record.status
            failJob(record, failedStage, e.message ?: "가사 가져오기 중 오류가 발생했습니다.")
        } finally {
            if (record.status == LyricsFetchStage.COMPLETED || record.status == LyricsFetchStage.FAILED) {
                activeJobByTrack.remove(record.musicFileId, record.jobId)
            }
        }
    }

    private fun stageOrderIndex(stage: LyricsFetchStage): Int = when (stage) {
        LyricsFetchStage.QUEUED, LyricsFetchStage.SEARCHING_DB -> 0
        LyricsFetchStage.NORMALIZING_QUERY -> 1
        LyricsFetchStage.PREPARING_AUDIO -> 2
        LyricsFetchStage.ALIGNING_TIMELINE -> 3
        LyricsFetchStage.SAVING, LyricsFetchStage.COMPLETED, LyricsFetchStage.FAILED -> 4
    }

    private fun hasReusableAudioChunks(record: LyricsJobRecord): Boolean {
        val source = record.audioSourceFile ?: return false
        val chunks = record.preparedChunks?.chunks ?: return false
        return source.exists() && chunks.isNotEmpty() && chunks.all { it.file.exists() }
    }

    private fun runAudioPassWithConcurrencyGuard(
        record: LyricsJobRecord,
        primaryQuery: LyricsSearchQuery,
        startStageIndex: Int
    ): String {
        audioConcurrencyLimiter.acquire()
        try {
            val needPrepareAudio = startStageIndex <= stageOrderIndex(LyricsFetchStage.PREPARING_AUDIO) ||
                !hasReusableAudioChunks(record)

            if (needPrepareAudio) {
                record.cleanupWorkDir()
                val tempDir = Files.createTempDirectory("musichub-lyrics-").toFile()
                record.audioWorkDir = tempDir
                record.resumeFromStage = LyricsFetchStage.PREPARING_AUDIO
                record.status = LyricsFetchStage.PREPARING_AUDIO
                record.updateStep(LyricsFetchStage.PREPARING_AUDIO, LyricsStepStatus.ACTIVE, "음원을 내려받아 분석용으로 준비하고 있습니다.")

                val ext = record.fileName.substringAfterLast('.', "mp3")
                val sourceFile = File(tempDir, "source.$ext")
                storageService.getObject(record.storageKey).use { input ->
                    sourceFile.outputStream().use { out -> input.copyTo(out) }
                }

                val chunkResult = audioChunker.prepareChunks(sourceFile, tempDir)
                record.audioSourceFile = sourceFile
                record.preparedChunks = chunkResult
                record.usingCompactRetryChunks = false
                record.alignmentObservationsByChunk.clear()
                record.transcriptionObservationsByChunk.clear()
                record.updateStep(
                    LyricsFetchStage.PREPARING_AUDIO,
                    LyricsStepStatus.DONE,
                    "음원 분석 준비 완료 (${chunkResult.totalDurationSec.toInt()}초)"
                )
            }

            val tempDir = record.audioWorkDir!!
            val sourceFile = record.audioSourceFile!!
            val chunkResult = record.preparedChunks!!

            record.resumeFromStage = LyricsFetchStage.ALIGNING_TIMELINE
            record.status = LyricsFetchStage.ALIGNING_TIMELINE
            val effectiveQuery = record.effectiveQuery ?: primaryQuery
            var resolvedQuery = effectiveQuery

            if (record.verifiedPlainLyrics.isNullOrBlank() && !record.audioSongIdentified) {
                record.updateStep(
                    LyricsFetchStage.ALIGNING_TIMELINE,
                    LyricsStepStatus.ACTIVE,
                    "음원에서 곡 정보와 원문 가사를 파악하고 있습니다."
                )
                val probeChunk = if (chunkResult.chunks.size > 1) chunkResult.chunks[1] else chunkResult.chunks.first()
                val identified = try {
                    geminiLyricsClient.identifySongAndSearchLyricsWithAudio(
                        chunkFile = probeChunk.file,
                        hintTitle = effectiveQuery.title,
                        hintArtist = effectiveQuery.artist,
                        durationSec = chunkResult.totalDurationSec
                    )
                } catch (e: Exception) {
                    if (e.cause is org.springframework.web.client.RestClientResponseException) {
                        throw e
                    }
                    logger.warn("Audio song identification failed, falling back to pure audio transcription: {}", e.message)
                    GeminiAudioSongIdentificationResult(found = false)
                }

                if (identified.instrumental) {
                    throw LrcValidationException("가사가 없는 연주곡으로 판별되었습니다.")
                }

                val discoveredQueries = buildIdentifiedQueries(identified)
                if (discoveredQueries.isNotEmpty()) {
                    resolvedQuery = discoveredQueries.first()
                    record.effectiveQuery = resolvedQuery

                    val novelQueries = discoveredQueries.filterNot { record.triedQueryKeys.contains(queryKey(it)) }
                    if (novelQueries.isNotEmpty()) {
                        recordTriedQueries(record, novelQueries)
                        val displaySong = listOfNotNull(resolvedQuery.artist, resolvedQuery.title).joinToString(" - ")
                        record.updateStep(
                            LyricsFetchStage.ALIGNING_TIMELINE,
                            LyricsStepStatus.ACTIVE,
                            "음원에서 파악한 곡 정보($displaySong)로 가사 DB를 다시 검색하고 있습니다."
                        )
                        val pass25 = lrclibClient.findBestMatch(novelQueries, null, record.durationMs)
                        if (pass25 != null && !pass25.syncedLyrics.isNullOrBlank() && !pass25.durationMismatched) {
                            val matchedName = listOfNotNull(pass25.record.artistName, pass25.record.trackName).joinToString(" - ")
                            record.resolvedSource = LyricsFetchSource.LRCLIB_AUDIO_IDENTIFIED
                            record.audioSongIdentified = true
                            record.updateStep(
                                LyricsFetchStage.ALIGNING_TIMELINE,
                                LyricsStepStatus.DONE,
                                "음원으로 파악한 곡 정보($matchedName)로 싱크 가사를 찾았습니다."
                            )
                            return pass25.syncedLyrics
                        }
                        if (pass25?.plainLyrics != null) {
                            record.verifiedPlainLyrics = pass25.plainLyrics
                            record.resolvedSource = LyricsFetchSource.LRCLIB_AUDIO_IDENTIFIED
                            val matchedName = listOfNotNull(pass25.record.artistName, pass25.record.trackName).joinToString(" - ")
                            record.updateStep(
                                LyricsFetchStage.ALIGNING_TIMELINE,
                                LyricsStepStatus.ACTIVE,
                                "음원으로 파악한 곡 정보($matchedName)의 원문 가사로 싱크를 맞추고 있습니다."
                            )
                        }
                    }
                }

                if (record.verifiedPlainLyrics.isNullOrBlank() && identified.found && identified.lines.isNotEmpty()) {
                    record.verifiedPlainLyrics = identified.lines.map { it.trim() }.filter { it.isNotEmpty() }.joinToString("\n")
                }
                record.audioSongIdentified = true
            } else {
                val alignDetail = if (record.strategy == LyricsFetchStrategy.AI_AUDIO_ONLY || record.verifiedPlainLyrics.isNullOrBlank()) {
                    "오디오를 직접 분석해 가사와 싱크를 생성하고 있습니다."
                } else {
                    "확보한 원문 가사의 싱크를 음원에 맞추고 있습니다."
                }
                record.updateStep(
                    LyricsFetchStage.ALIGNING_TIMELINE,
                    LyricsStepStatus.ACTIVE,
                    alignDetail
                )
            }

            return alignOrTranscribeWithSingleRetry(
                record = record,
                sourceFile = sourceFile,
                tempDir = tempDir,
                initialChunks = chunkResult,
                primaryQuery = resolvedQuery
            )
        } finally {
            audioConcurrencyLimiter.release()
        }
    }

    private fun queryKey(query: LyricsSearchQuery): String =
        "${query.artist?.trim()?.lowercase() ?: ""}|${query.title.trim().lowercase()}"

    private fun recordTriedQueries(record: LyricsJobRecord, queries: List<LyricsSearchQuery>) {
        queries.forEach { record.triedQueryKeys.add(queryKey(it)) }
    }

    private fun buildIdentifiedQueries(identified: GeminiAudioSongIdentificationResult): List<LyricsSearchQuery> {
        val raw = mutableListOf<LyricsSearchQuery>()
        for (candidate in identified.searchCandidates) {
            val cleanTitle = candidate.title.trim()
            if (cleanTitle.isNotEmpty()) {
                raw.add(
                    LyricsSearchQuery(
                        artist = candidate.artist?.trim()?.takeIf { it.isNotEmpty() },
                        title = cleanTitle
                    )
                )
            }
        }
        val cleanTitle = identified.title?.trim()?.takeIf { it.isNotEmpty() }
        val cleanArtist = identified.artist?.trim()?.takeIf { it.isNotEmpty() }
        if (cleanTitle != null) {
            raw.add(LyricsSearchQuery(artist = cleanArtist, title = cleanTitle))
            raw.addAll(lyricsQueryCleaner.buildCandidates(cleanTitle, cleanArtist, ""))
        }
        return raw.distinctBy { queryKey(it) }
    }

    private fun alignOrTranscribeWithSingleRetry(
        record: LyricsJobRecord,
        sourceFile: File,
        tempDir: File,
        initialChunks: ChunkedAudioResult,
        primaryQuery: LyricsSearchQuery
    ): String {
        val verifiedPlainLyrics = record.verifiedPlainLyrics
        return try {
            runAlignmentAttempt(record, initialChunks, verifiedPlainLyrics, primaryQuery)
        } catch (firstErr: LrcValidationException) {
            if (maxValidationRetries < 1 || record.usingCompactRetryChunks) {
                if (!verifiedPlainLyrics.isNullOrBlank() && record.usingCompactRetryChunks) {
                    return fallbackToPureTranscription(record, initialChunks, primaryQuery, firstErr)
                }
                throw firstErr
            }
            logger.warn("First alignment validation failed for job {}: {}. Retrying once with 30s chunks.", record.jobId, firstErr.message)
            record.updateStep(
                LyricsFetchStage.ALIGNING_TIMELINE,
                LyricsStepStatus.ACTIVE,
                "싱크 정밀도를 높여 다시 맞추고 있습니다."
            )
            val retryDir = File(tempDir, "retry").apply { mkdirs() }
            val retryChunks = audioChunker.prepareChunks(
                sourceFile = sourceFile,
                workDir = retryDir,
                chunkLengthSec = 30.0,
                overlapSec = 3.0
            )
            record.preparedChunks = retryChunks
            record.usingCompactRetryChunks = true
            record.alignmentObservationsByChunk.clear()
            record.transcriptionObservationsByChunk.clear()
            try {
                runAlignmentAttempt(record, retryChunks, verifiedPlainLyrics, primaryQuery)
            } catch (secondErr: LrcValidationException) {
                if (verifiedPlainLyrics.isNullOrBlank()) {
                    throw secondErr
                }
                fallbackToPureTranscription(record, retryChunks, primaryQuery, secondErr)
            }
        }.also {
            record.updateStep(LyricsFetchStage.ALIGNING_TIMELINE, LyricsStepStatus.DONE, "가사 싱크 생성 및 검증을 완료했습니다.")
        }
    }

    private fun fallbackToPureTranscription(
        record: LyricsJobRecord,
        chunks: ChunkedAudioResult,
        primaryQuery: LyricsSearchQuery,
        cause: LrcValidationException
    ): String {
        logger.warn(
            "Aligned lyrics validation still failed for job {} ({}). Falling back to direct audio transcription.",
            record.jobId,
            cause.message
        )
        record.verifiedPlainLyrics = null
        record.resolvedSource = LyricsFetchSource.AI_AUDIO
        record.alignmentObservationsByChunk.clear()
        record.transcriptionObservationsByChunk.clear()
        record.updateStep(
            LyricsFetchStage.ALIGNING_TIMELINE,
            LyricsStepStatus.ACTIVE,
            "원문 가사와 음원 구성이 달라 오디오 기준으로 가사 싱크를 다시 생성하고 있습니다."
        )
        return runAlignmentAttempt(record, chunks, null, primaryQuery)
    }

    private fun runAlignmentAttempt(
        record: LyricsJobRecord,
        chunkResult: ChunkedAudioResult,
        verifiedPlainLyrics: String?,
        primaryQuery: LyricsSearchQuery
    ): String {
        if (!verifiedPlainLyrics.isNullOrBlank()) {
            val cleanLines = verifiedPlainLyrics.lines()
                .map { it.trim() }
                .filter { it.isNotEmpty() }
            val numbered = cleanLines.mapIndexed { idx, text -> idx to text }
            val observations = mutableListOf<ChunkAlignmentObservation>()
            var cursorLineIndex = 0

            for (chunk in chunkResult.chunks) {
                val cached = record.alignmentObservationsByChunk[chunk.index]
                if (cached != null) {
                    observations.addAll(cached)
                    cursorLineIndex = advanceCursorLineIndex(
                        currentCursor = cursorLineIndex,
                        chunkObs = cached,
                        totalLines = cleanLines.size,
                        chunkDurationSec = chunk.durationSec,
                        totalDurationSec = chunkResult.totalDurationSec
                    )
                    continue
                }

                val windowStart = (cursorLineIndex - 3).coerceIn(0, (numbered.size - 1).coerceAtLeast(0))
                val candidateWindow = numbered.subList(windowStart, numbered.size)
                val aligned = geminiLyricsClient.alignChunkWithLyrics(
                    chunkFile = chunk.file,
                    chunkDurationSec = chunk.durationSec,
                    chunkStartSec = chunk.startSec,
                    totalDurationSec = chunkResult.totalDurationSec,
                    numberedLines = candidateWindow
                )
                val chunkObs = aligned.lines.map { line ->
                    ChunkAlignmentObservation(
                        chunkIndex = chunk.index,
                        chunkStartSec = chunk.startSec,
                        chunkDurationSec = chunk.durationSec,
                        lineIndex = line.lineIndex,
                        localTimeSec = line.timeSec
                    )
                }
                record.alignmentObservationsByChunk[chunk.index] = chunkObs
                observations.addAll(chunkObs)
                cursorLineIndex = advanceCursorLineIndex(
                    currentCursor = cursorLineIndex,
                    chunkObs = chunkObs,
                    totalLines = cleanLines.size,
                    chunkDurationSec = chunk.durationSec,
                    totalDurationSec = chunkResult.totalDurationSec
                )
            }

            return lrcPostProcessor.mergeAlignedChunks(
                originalLines = cleanLines,
                observations = observations,
                totalDurationSec = chunkResult.totalDurationSec
            )
        }

        val observations = mutableListOf<ChunkTranscriptionObservation>()
        for (chunk in chunkResult.chunks) {
            val cached = record.transcriptionObservationsByChunk[chunk.index]
            if (cached != null) {
                observations.addAll(cached)
                continue
            }

            val transcribed = geminiLyricsClient.transcribeAndAlignChunk(
                chunkFile = chunk.file,
                chunkDurationSec = chunk.durationSec,
                title = primaryQuery.title,
                artist = primaryQuery.artist
            )
            if (transcribed.instrumental) {
                record.transcriptionObservationsByChunk[chunk.index] = emptyList()
                continue
            }
            val chunkObs = transcribed.lines.map { line ->
                ChunkTranscriptionObservation(
                    chunkIndex = chunk.index,
                    chunkStartSec = chunk.startSec,
                    chunkDurationSec = chunk.durationSec,
                    localTimeSec = line.timeSec,
                    text = line.text
                )
            }
            record.transcriptionObservationsByChunk[chunk.index] = chunkObs
            observations.addAll(chunkObs)
        }
        return lrcPostProcessor.mergeTranscribedChunks(
            observations = observations,
            totalDurationSec = chunkResult.totalDurationSec
        )
    }

    private fun advanceCursorLineIndex(
        currentCursor: Int,
        chunkObs: List<ChunkAlignmentObservation>,
        totalLines: Int,
        chunkDurationSec: Double,
        totalDurationSec: Double
    ): Int {
        if (chunkObs.isEmpty() || totalLines <= 0) {
            return currentCursor
        }
        val durationRatio = if (totalDurationSec > 0.0) {
            (chunkDurationSec / totalDurationSec).coerceIn(0.05, 1.0)
        } else {
            0.5
        }
        val maxChunkAdvance = maxOf(18, kotlin.math.ceil(totalLines * durationRatio * 2.2).toInt())
        val maxAllowedIdx = minOf(totalLines - 1, currentCursor + maxChunkAdvance)

        var highestValid = currentCursor
        val sortedValid = chunkObs
            .filter { it.lineIndex in 0..maxAllowedIdx && it.lineIndex >= currentCursor - 3 }
            .sortedBy { it.localTimeSec }

        for (obs in sortedValid) {
            if (obs.lineIndex >= highestValid - 1 && obs.lineIndex > highestValid) {
                highestValid = obs.lineIndex
            }
        }
        return highestValid.coerceIn(currentCursor, totalLines - 1)
    }

    private fun finalizeSuccess(record: LyricsJobRecord, lrcText: String) {
        record.status = LyricsFetchStage.SAVING
        record.resumeFromStage = LyricsFetchStage.SAVING
        record.previewLyrics = lrcText

        val shouldAutoApply = record.applyStrategy == LyricsApplyStrategy.AUTO_IF_EMPTY && !record.hadExistingLyrics
        if (shouldAutoApply) {
            record.updateStep(LyricsFetchStage.SAVING, LyricsStepStatus.ACTIVE, "가사를 저장하고 음원 파일에 반영하고 있습니다.")
            val updatedDto = commitLyricsToTrack(record.userId, record.musicFileId, lrcText)
            record.musicFile = updatedDto
            record.autoApplied = true
            record.updateStep(LyricsFetchStage.SAVING, LyricsStepStatus.DONE, "가사가 자동으로 저장되었습니다.")
        } else {
            record.autoApplied = false
            record.updateStep(LyricsFetchStage.SAVING, LyricsStepStatus.DONE, "미리보기가 준비되었습니다. 확인 후 적용해 주세요.")
        }

        record.status = LyricsFetchStage.COMPLETED
        record.cleanupWorkDir()
    }

    private fun commitLyricsToTrack(userId: Long, musicFileId: Long, lyrics: String): MusicFileDto {
        val updatedEntity: MusicFile = transactionOperations.execute {
            val existing = musicFileService.getMusicFile(userId, musicFileId)
            musicFileService.updateMetadata(
                userId = userId,
                musicFileId = musicFileId,
                request = UpdateMusicMetadataRequest(
                    title = existing.title,
                    artist = existing.artist,
                    album = existing.album,
                    year = existing.year,
                    genre = existing.genre,
                    trackNumber = existing.trackNumber,
                    lyrics = lyrics
                )
            )
        } ?: throw IllegalStateException("가사 저장 트랜잭션 처리에 실패했습니다.")

        return musicFileService.toDto(updatedEntity)
    }

    private fun failJob(record: LyricsJobRecord, stage: LyricsFetchStage, message: String) {
        record.resumeFromStage = stage
        record.updateStep(stage, LyricsStepStatus.FAILED, message)
        record.errorMessage = message
        record.status = LyricsFetchStage.FAILED
    }

    private fun rateLimitKey(userId: Long): String = "ratelimit:lyrics-autofetch:$userId"

    private fun RateLimitQuotaStatus.toResponse(): LyricsQuotaResponse = LyricsQuotaResponse(
        remaining = remaining,
        limit = limit,
        resetAfterSeconds = resetAfterSeconds
    )
}
