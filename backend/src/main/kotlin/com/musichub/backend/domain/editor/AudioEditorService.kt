package com.musichub.backend.domain.editor

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileDto
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileService
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.music.TagSyncStatus
import com.musichub.backend.domain.storage.StorageKeyBuilder
import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.domain.user.UserRepository
import com.musichub.backend.global.exception.RateLimitExceededException
import com.musichub.backend.global.ratelimit.RateLimiterService
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionOperations
import java.io.ByteArrayInputStream
import java.io.File
import java.nio.file.Files
import java.time.Duration
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executor
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import kotlin.math.abs

enum class AudioEditSaveMode {
    OVERWRITE,
    COPY
}

enum class AudioEditJobStatus {
    UPLOADING,
    COMPLETED,
    FAILED
}

data class AudioPreviewResponse(
    val musicFileId: Long,
    val durationMs: Long?,
    val previewUrl: String
)

data class WaveformResponse(
    val musicFileId: Long,
    val durationMs: Long,
    val sampleCount: Int,
    val peaks: List<Float>,
    val previewUrl: String
)

data class AudioEditRequest(
    val startMs: Long,
    val endMs: Long,
    val gainDb: Double = 0.0,
    val fadeInMs: Long = 0L,
    val fadeOutMs: Long = 0L,
    val saveMode: AudioEditSaveMode = AudioEditSaveMode.COPY,
    val copyTitle: String? = null
)

data class AudioEditJobResponse(
    val jobId: String,
    val musicFileId: Long,
    val saveMode: AudioEditSaveMode,
    val status: AudioEditJobStatus,
    val renderedDurationMs: Long? = null,
    val renderedFileSize: Long? = null,
    val musicFile: MusicFileDto? = null,
    val storageDeltaBytes: Long? = null,
    val errorMessage: String? = null
)

private data class AudioEditJobRecord(
    val jobId: String,
    val userId: Long,
    val musicFileId: Long,
    val saveMode: AudioEditSaveMode,
    @Volatile var status: AudioEditJobStatus,
    val renderedDurationMs: Long? = null,
    val renderedFileSize: Long? = null,
    @Volatile var musicFile: MusicFileDto? = null,
    @Volatile var storageDeltaBytes: Long? = null,
    @Volatile var errorMessage: String? = null,
    val createdAt: Instant = Instant.now()
) {
    fun toResponse(): AudioEditJobResponse = AudioEditJobResponse(
        jobId = jobId,
        musicFileId = musicFileId,
        saveMode = saveMode,
        status = status,
        renderedDurationMs = renderedDurationMs,
        renderedFileSize = renderedFileSize,
        musicFile = musicFile,
        storageDeltaBytes = storageDeltaBytes,
        errorMessage = errorMessage
    )
}

private data class PreparedAudioRenderContext(
    val userId: Long,
    val userEmail: String,
    val musicFileId: Long,
    val request: AudioEditRequest,
    val extension: String,
    val sourceStorageKey: String,
    val sourceMimeType: String,
    val sourceArtworkStorageKey: String?,
    val sourceArtworkMimeType: String?,
    val tempDir: File,
    val outputFile: File,
    val rendered: RenderedAudioResult
)

private data class CachedWaveformPayload(
    val durationMs: Long = 0L,
    val peaks: List<Float> = emptyList()
)

@Service
class AudioEditorService(
    private val musicFileRepository: MusicFileRepository,
    private val userRepository: UserRepository,
    private val storageService: StorageService,
    private val musicFileService: MusicFileService,
    private val audioEditorEngine: AudioEditorEngine,
    private val rateLimiterService: RateLimiterService,
    private val transactionOperations: TransactionOperations = TransactionOperations.withoutTransaction(),
    @Value("\${musichub.storage.quota.system-max-bytes}") private val systemMaxBytes: Long,
    @Value("\${musichub.storage.quota.per-user-max-bytes}") private val perUserMaxBytes: Long,
    private val backgroundExecutor: Executor = Executor { runnable ->
        CompletableFuture.runAsync(runnable)
    },
    private val storageKeyBuilder: StorageKeyBuilder = StorageKeyBuilder()
) {

    @Autowired
    constructor(
        musicFileRepository: MusicFileRepository,
        userRepository: UserRepository,
        storageService: StorageService,
        musicFileService: MusicFileService,
        audioEditorEngine: AudioEditorEngine,
        rateLimiterService: RateLimiterService,
        transactionOperations: TransactionOperations,
        @Value("\${musichub.storage.quota.system-max-bytes}") systemMaxBytes: Long,
        @Value("\${musichub.storage.quota.per-user-max-bytes}") perUserMaxBytes: Long,
        storageKeyBuilder: StorageKeyBuilder
    ) : this(
        musicFileRepository = musicFileRepository,
        userRepository = userRepository,
        storageService = storageService,
        musicFileService = musicFileService,
        audioEditorEngine = audioEditorEngine,
        rateLimiterService = rateLimiterService,
        transactionOperations = transactionOperations,
        systemMaxBytes = systemMaxBytes,
        perUserMaxBytes = perUserMaxBytes,
        backgroundExecutor = Executor { runnable -> CompletableFuture.runAsync(runnable) },
        storageKeyBuilder = storageKeyBuilder
    )

    private val logger = LoggerFactory.getLogger(javaClass)
    private val activeUserEdits = ConcurrentHashMap.newKeySet<Long>()
    private val renderSemaphore = Semaphore(2)
    private val editJobs = ConcurrentHashMap<String, AudioEditJobRecord>()
    private val waveformCache: Cache<String, CachedWaveformPayload> = Caffeine.newBuilder()
        .maximumSize(MAX_WAVEFORM_CACHE_SIZE)
        .expireAfterWrite(WAVEFORM_CACHE_TTL)
        .build()

    companion object {
        private const val DEFAULT_WAVEFORM_SAMPLES = 240
        private const val MIN_WAVEFORM_SAMPLES = 60
        private const val MAX_WAVEFORM_SAMPLES = 480
        private const val MAX_WAVEFORM_CACHE_SIZE = 1_000L
        private val WAVEFORM_CACHE_TTL = Duration.ofHours(24)
        private val JOB_RETENTION = Duration.ofMinutes(30)
        private const val MIN_OUTPUT_DURATION_MS = 500L
        private const val MIN_GAIN_DB = -20.0
        private const val MAX_GAIN_DB = 12.0
        private const val MAX_FADE_MS = 5000L
        private const val EDIT_RATE_LIMIT_MAX = 15L
        private val EDIT_RATE_LIMIT_WINDOW = Duration.ofMinutes(10)
        private const val PRESIGNED_RATE_LIMIT_KEY_PREFIX = "ratelimit:presigned:"
        private const val PRESIGNED_RATE_LIMIT_MAX = 120L
        private val PRESIGNED_RATE_LIMIT_WINDOW = Duration.ofMinutes(1)
    }

    fun getPreviewUrl(userId: Long, musicFileId: Long): AudioPreviewResponse {
        val allowed = rateLimiterService.tryAcquire(
            key = "$PRESIGNED_RATE_LIMIT_KEY_PREFIX$userId",
            maxRequests = PRESIGNED_RATE_LIMIT_MAX,
            window = PRESIGNED_RATE_LIMIT_WINDOW
        )
        if (!allowed) {
            throw RateLimitExceededException("요청 횟수 제한(분당 ${PRESIGNED_RATE_LIMIT_MAX}회)을 초과했습니다. 잠시 후 다시 시도해 주세요.")
        }

        val musicFile = musicFileRepository.findByIdAndUserId(musicFileId, userId)
            .filter { it.status == MusicFileStatus.ACTIVE }
            .orElseThrow { NoSuchElementException("음악 파일을 찾을 수 없습니다.") }

        val previewUrl = storageService.generatePresignedGetUrl(musicFile.storageKey)
        return AudioPreviewResponse(
            musicFileId = musicFile.id,
            durationMs = musicFile.durationMs,
            previewUrl = previewUrl
        )
    }

    fun getWaveform(userId: Long, musicFileId: Long, samples: Int = DEFAULT_WAVEFORM_SAMPLES): WaveformResponse {
        val musicFile = musicFileRepository.findByIdAndUserId(musicFileId, userId)
            .filter { it.status == MusicFileStatus.ACTIVE }
            .orElseThrow { NoSuchElementException("음악 파일을 찾을 수 없습니다.") }

        val clampedSamples = samples.coerceIn(MIN_WAVEFORM_SAMPLES, MAX_WAVEFORM_SAMPLES)
        val previewUrl = storageService.generatePresignedGetUrl(musicFile.storageKey)
        val cacheKey = "waveform:${musicFile.storageKey}:$clampedSamples"

        readCachedWaveform(cacheKey)?.let { cached ->
            if (cached.peaks.isNotEmpty() && cached.durationMs > 0L) {
                return WaveformResponse(
                    musicFileId = musicFile.id,
                    durationMs = cached.durationMs,
                    sampleCount = cached.peaks.size,
                    peaks = cached.peaks,
                    previewUrl = previewUrl
                )
            }
        }

        val extension = resolveExtension(musicFile.fileName)
        val tempDir = Files.createTempDirectory("musichub-wave-${musicFile.id}-").toFile()
        val inputFile = File(tempDir, "input.$extension")

        try {
            storageService.getObject(musicFile.storageKey).use { input ->
                inputFile.outputStream().use { out -> input.copyTo(out) }
            }

            val analysis = audioEditorEngine.extractWaveformPeaks(inputFile, clampedSamples)
            writeCachedWaveform(cacheKey, CachedWaveformPayload(analysis.durationMs, analysis.peaks))

            return WaveformResponse(
                musicFileId = musicFile.id,
                durationMs = analysis.durationMs,
                sampleCount = analysis.peaks.size,
                peaks = analysis.peaks,
                previewUrl = previewUrl
            )
        } finally {
            tempDir.deleteRecursively()
        }
    }

    /**
     * 1단계(동기): FFmpeg로 백엔드 로컬 파일에 편집 결과를 즉시 생성하고 쿼터/파라미터를 검증
     * 2단계(비동기): 생성된 로컬 파일을 R2에 업로드하고 DB를 최종 반영
     */
    fun startEditJob(userId: Long, musicFileId: Long, request: AudioEditRequest): AudioEditJobResponse {
        validateBasicRequest(request)

        val allowed = rateLimiterService.tryAcquire(
            key = "ratelimit:audio-edit:$userId",
            maxRequests = EDIT_RATE_LIMIT_MAX,
            window = EDIT_RATE_LIMIT_WINDOW
        )
        if (!allowed) {
            throw RateLimitExceededException("음원 편집 요청 횟수 제한(10분당 ${EDIT_RATE_LIMIT_MAX}회)을 초과했습니다. 잠시 후 다시 시도해 주세요.")
        }

        if (!activeUserEdits.add(userId)) {
            throw IllegalStateException("이미 다른 음원을 편집 처리 중입니다. 완료 후 다시 시도해 주세요.")
        }

        val tempDir = Files.createTempDirectory("musichub-edit-$musicFileId-").toFile()
        var handoffToBackground = false
        var markedSyncing = false

        try {
            val sourceFile = musicFileRepository.findByIdAndUserId(musicFileId, userId)
                .filter { it.status == MusicFileStatus.ACTIVE }
                .orElseThrow { NoSuchElementException("음악 파일을 찾을 수 없습니다.") }

            if (sourceFile.tagSyncStatus == TagSyncStatus.SYNCING) {
                throw IllegalStateException("현재 클라우드 동기화가 진행 중인 음원은 편집할 수 없습니다. 잠시 후 다시 시도해 주세요.")
            }

            if (request.saveMode == AudioEditSaveMode.COPY) {
                validateStorageQuotas(userId, 1L)
            }

            val extension = resolveExtension(sourceFile.fileName)
            val inputFile = File(tempDir, "input.$extension")
            val outputFile = File(tempDir, "output.$extension")

            var semaphoreAcquired = false
            val rendered: RenderedAudioResult
            try {
                // Download from R2 before acquiring FFmpeg semaphore so network latency does not block other renders
                storageService.getObject(sourceFile.storageKey).use { input ->
                    inputFile.outputStream().use { out -> input.copyTo(out) }
                }

                semaphoreAcquired = renderSemaphore.tryAcquire(30, TimeUnit.SECONDS)
                if (!semaphoreAcquired) {
                    throw IllegalStateException("현재 서버의 음원 편집 작업이 많습니다. 잠시 후 다시 시도해 주세요.")
                }

                val probeInfo = audioEditorEngine.probeAudio(inputFile)
                val effectiveEndMs = validateAgainstSourceDuration(request, probeInfo.durationMs)

                val renderOptions = AudioEditRenderOptions(
                    startMs = request.startMs,
                    endMs = effectiveEndMs,
                    gainDb = request.gainDb,
                    fadeInMs = request.fadeInMs,
                    fadeOutMs = request.fadeOutMs
                )

                rendered = audioEditorEngine.renderEditedAudio(
                    inputFile = inputFile,
                    outputFile = outputFile,
                    extension = extension,
                    options = renderOptions,
                    sourceSampleRate = probeInfo.sampleRate
                )
            } finally {
                if (semaphoreAcquired) {
                    renderSemaphore.release()
                }
                if (inputFile.exists()) {
                    inputFile.delete()
                }
            }

            val userEmail = transactionOperations.execute {
                val latest = musicFileRepository.findByIdAndUserId(musicFileId, userId)
                    .filter { it.status == MusicFileStatus.ACTIVE }
                    .orElseThrow { NoSuchElementException("음악 파일을 찾을 수 없습니다.") }

                if (latest.tagSyncStatus == TagSyncStatus.SYNCING) {
                    throw IllegalStateException("현재 클라우드 동기화가 진행 중인 음원은 편집할 수 없습니다. 잠시 후 다시 시도해 주세요.")
                }

                when (request.saveMode) {
                    AudioEditSaveMode.COPY -> validateStorageQuotas(userId, rendered.fileSize)
                    AudioEditSaveMode.OVERWRITE -> {
                        val deltaBytes = rendered.fileSize - latest.fileSize
                        if (deltaBytes > 0) {
                            validateStorageQuotas(userId, deltaBytes)
                        }
                        latest.tagSyncStatus = TagSyncStatus.SYNCING
                        latest.updatedAt = Instant.now()
                        musicFileRepository.save(latest)
                        markedSyncing = true
                    }
                }
                latest.user.email
            }!!

            val context = PreparedAudioRenderContext(
                userId = userId,
                userEmail = userEmail,
                musicFileId = musicFileId,
                request = request,
                extension = extension,
                sourceStorageKey = sourceFile.storageKey,
                sourceMimeType = sourceFile.mimeType,
                sourceArtworkStorageKey = sourceFile.artworkStorageKey,
                sourceArtworkMimeType = sourceFile.artworkMimeType,
                tempDir = tempDir,
                outputFile = outputFile,
                rendered = rendered
            )

            pruneExpiredJobs()
            val jobId = UUID.randomUUID().toString()
            val record = AudioEditJobRecord(
                jobId = jobId,
                userId = userId,
                musicFileId = musicFileId,
                saveMode = request.saveMode,
                status = AudioEditJobStatus.UPLOADING,
                renderedDurationMs = rendered.durationMs,
                renderedFileSize = rendered.fileSize
            )
            editJobs[jobId] = record
            val initialResponse = record.toResponse()

            backgroundExecutor.execute {
                uploadRenderedFileToR2(jobId, context)
            }
            handoffToBackground = true

            return initialResponse
        } catch (e: Exception) {
            if (!handoffToBackground) {
                if (markedSyncing) {
                    restoreSyncStatusAfterOverwriteFailure(userId, musicFileId)
                }
                activeUserEdits.remove(userId)
                tempDir.deleteRecursively()
            }
            throw e
        }
    }

    fun getEditJobStatus(userId: Long, jobId: String): AudioEditJobResponse {
        val record = editJobs[jobId]
            ?.takeIf { it.userId == userId }
            ?: throw NoSuchElementException("음원 편집 작업 정보를 찾을 수 없습니다.")
        return record.toResponse()
    }

    private fun uploadRenderedFileToR2(jobId: String, context: PreparedAudioRenderContext) {
        val record = editJobs[jobId]
        val uploadedKeys = mutableListOf<String>()

        try {
            val newStorageKey = storageKeyBuilder.audioKey(context.userEmail, context.extension)
            context.outputFile.inputStream().use { stream ->
                storageService.upload(
                    key = newStorageKey,
                    inputStream = stream,
                    contentLength = context.rendered.fileSize,
                    mimeType = context.sourceMimeType
                )
            }
            uploadedKeys.add(newStorageKey)

            when (context.request.saveMode) {
                AudioEditSaveMode.OVERWRITE -> {
                    val result = persistOverwrite(
                        userId = context.userId,
                        musicFileId = context.musicFileId,
                        expectedOldKey = context.sourceStorageKey,
                        newStorageKey = newStorageKey,
                        rendered = context.rendered
                    )
                    uploadedKeys.remove(newStorageKey)
                    safeDeleteOldStorageObject(result.oldStorageKey)
                    record?.apply {
                        musicFile = result.dto
                        storageDeltaBytes = result.deltaBytes
                        status = AudioEditJobStatus.COMPLETED
                    }
                }

                AudioEditSaveMode.COPY -> {
                    val clonedArtwork = duplicateArtworkIfPresent(
                        userEmail = context.userEmail,
                        artworkKey = context.sourceArtworkStorageKey,
                        artworkMimeType = context.sourceArtworkMimeType,
                        uploadedKeys = uploadedKeys
                    )

                    val savedDto = persistCopy(
                        userId = context.userId,
                        sourceFileId = context.musicFileId,
                        request = context.request,
                        extension = context.extension,
                        newStorageKey = newStorageKey,
                        rendered = context.rendered,
                        clonedArtworkKey = clonedArtwork?.first,
                        clonedArtworkMime = clonedArtwork?.second
                    )
                    uploadedKeys.clear()
                    record?.apply {
                        musicFile = savedDto
                        storageDeltaBytes = context.rendered.fileSize
                        status = AudioEditJobStatus.COMPLETED
                    }
                }
            }
        } catch (e: Exception) {
            logger.error(
                "편집 음원 R2 반영 실패 (jobId={}, trackId={}): {}",
                jobId,
                context.musicFileId,
                e.message,
                e
            )
            uploadedKeys.forEach { key ->
                safeDeleteOldStorageObject(key)
            }
            if (context.request.saveMode == AudioEditSaveMode.OVERWRITE) {
                restoreSyncStatusAfterOverwriteFailure(context.userId, context.musicFileId)
            }
            record?.apply {
                errorMessage = e.message ?: "클라우드 저장소에 음원을 반영하지 못했습니다."
                status = AudioEditJobStatus.FAILED
            }
        } finally {
            activeUserEdits.remove(context.userId)
            context.tempDir.deleteRecursively()
        }
    }

    private fun restoreSyncStatusAfterOverwriteFailure(userId: Long, musicFileId: Long) {
        try {
            transactionOperations.execute {
                val file = musicFileRepository.findByIdAndUserId(musicFileId, userId).orElse(null)
                if (file != null && file.tagSyncStatus == TagSyncStatus.SYNCING) {
                    file.tagSyncStatus = TagSyncStatus.SYNCED
                    musicFileRepository.save(file)
                }
            }
        } catch (ex: Exception) {
            logger.warn("편집 실패 후 tagSyncStatus 복원 실패 (trackId={}): {}", musicFileId, ex.message)
        }
    }

    private data class OverwritePersistenceResult(
        val dto: MusicFileDto,
        val oldStorageKey: String,
        val deltaBytes: Long
    )

    private fun persistOverwrite(
        userId: Long,
        musicFileId: Long,
        expectedOldKey: String,
        newStorageKey: String,
        rendered: RenderedAudioResult
    ): OverwritePersistenceResult {
        return transactionOperations.execute {
            val latestFile = musicFileRepository.findByIdAndUserId(musicFileId, userId)
                .filter { it.status == MusicFileStatus.ACTIVE }
                .orElseThrow { NoSuchElementException("음악 파일을 찾을 수 없습니다.") }

            if (latestFile.storageKey != expectedOldKey) {
                throw IllegalStateException("편집 중 원본 파일이 변경되었습니다. 다시 시도해 주세요.")
            }

            val deltaBytes = rendered.fileSize - latestFile.fileSize
            if (deltaBytes > 0) {
                validateStorageQuotas(userId, deltaBytes)
            }

            val oldKey = latestFile.storageKey
            latestFile.storageKey = newStorageKey
            latestFile.fileSize = rendered.fileSize
            latestFile.durationMs = rendered.durationMs
            latestFile.tagSyncStatus = TagSyncStatus.SYNCED
            latestFile.updatedAt = Instant.now()

            val user = latestFile.user
            if (deltaBytes > 0) {
                user.addStorageUsage(deltaBytes)
            } else if (deltaBytes < 0) {
                user.subtractStorageUsage(-deltaBytes)
            }

            userRepository.save(user)
            val saved = musicFileRepository.save(latestFile)
            OverwritePersistenceResult(
                dto = musicFileService.toDto(saved),
                oldStorageKey = oldKey,
                deltaBytes = deltaBytes
            )
        }!!
    }

    private fun persistCopy(
        userId: Long,
        sourceFileId: Long,
        request: AudioEditRequest,
        extension: String,
        newStorageKey: String,
        rendered: RenderedAudioResult,
        clonedArtworkKey: String?,
        clonedArtworkMime: String?
    ): MusicFileDto {
        return transactionOperations.execute {
            val source = musicFileRepository.findByIdAndUserId(sourceFileId, userId)
                .filter { it.status == MusicFileStatus.ACTIVE }
                .orElseThrow { NoSuchElementException("원본 음악 파일을 찾을 수 없습니다.") }

            val user = userRepository.findById(userId)
                .orElseThrow { IllegalArgumentException("사용자를 찾을 수 없습니다.") }

            validateStorageQuotas(userId, rendered.fileSize)

            val baseTitle = source.title?.takeIf { it.isNotBlank() }
                ?: source.fileName.substringBeforeLast('.', source.fileName)
            val resolvedTitle = (request.copyTitle?.trim()?.takeIf { it.isNotBlank() }
                ?: "$baseTitle (편집본)").take(500)

            val baseFileName = source.fileName.substringBeforeLast('.', source.fileName)
            val resolvedFileName = "${baseFileName.take(470)} (편집본).$extension".take(500)

            val copyEntity = MusicFile(
                user = user,
                storageKey = newStorageKey,
                fileName = resolvedFileName,
                mimeType = source.mimeType,
                fileSize = rendered.fileSize,
                title = resolvedTitle,
                artist = source.artist,
                album = source.album,
                year = source.year,
                genre = source.genre,
                trackNumber = source.trackNumber,
                durationMs = rendered.durationMs,
                lyrics = source.lyrics,
                artworkStorageKey = clonedArtworkKey,
                artworkMimeType = clonedArtworkMime,
                status = MusicFileStatus.ACTIVE,
                tagSyncStatus = TagSyncStatus.SYNCED,
                extractedByPlatform = source.extractedByPlatform
            )

            user.addStorageUsage(rendered.fileSize)
            userRepository.save(user)
            val saved = musicFileRepository.save(copyEntity)
            musicFileService.toDto(saved)
        }!!
    }

    private fun duplicateArtworkIfPresent(
        userEmail: String,
        artworkKey: String?,
        artworkMimeType: String?,
        uploadedKeys: MutableList<String>
    ): Pair<String, String>? {
        if (artworkKey == null) return null
        return try {
            val artworkBytes = storageService.getObject(artworkKey).use { it.readAllBytes() }
            if (artworkBytes.isEmpty()) return null

            val artExt = if (artworkMimeType?.contains("png", ignoreCase = true) == true) "png" else "jpg"
            val newArtKey = storageKeyBuilder.artworkKey(userEmail, artExt)
            val resolvedMime = artworkMimeType ?: "image/jpeg"

            storageService.upload(
                key = newArtKey,
                inputStream = ByteArrayInputStream(artworkBytes),
                contentLength = artworkBytes.size.toLong(),
                mimeType = resolvedMime
            )
            uploadedKeys.add(newArtKey)
            newArtKey to resolvedMime
        } catch (e: Exception) {
            logger.warn("사본 저장 중 아트워크 복제 실패 (key={}): {}", artworkKey, e.message)
            null
        }
    }

    internal fun validateBasicRequest(request: AudioEditRequest) {
        if (request.startMs < 0L) {
            throw IllegalArgumentException("시작 시간은 0 이상이어야 합니다.")
        }
        if (request.endMs <= request.startMs) {
            throw IllegalArgumentException("종료 시간은 시작 시간보다 커야 합니다.")
        }
        if (request.endMs - request.startMs < MIN_OUTPUT_DURATION_MS) {
            throw IllegalArgumentException("편집 후 음원 길이는 최소 0.5초 이상이어야 합니다.")
        }
        if (!request.gainDb.isFinite() || request.gainDb < MIN_GAIN_DB || request.gainDb > MAX_GAIN_DB) {
            throw IllegalArgumentException("음량 조절 범위는 -20dB ~ +12dB 사이여야 합니다.")
        }
        if (request.fadeInMs !in 0L..MAX_FADE_MS || request.fadeOutMs !in 0L..MAX_FADE_MS) {
            throw IllegalArgumentException("페이드 시간은 0초 ~ 5초 사이여야 합니다.")
        }
        if (request.fadeInMs + request.fadeOutMs > request.endMs - request.startMs) {
            throw IllegalArgumentException("페이드 인과 페이드 아웃 시간의 합이 선택된 구간 길이보다 길 수 없습니다.")
        }
    }

    internal fun validateAgainstSourceDuration(request: AudioEditRequest, sourceDurationMs: Long): Long {
        if (request.startMs >= sourceDurationMs - MIN_OUTPUT_DURATION_MS) {
            throw IllegalArgumentException("시작 시간이 음원 길이에 너무 가깝거나 초과했습니다.")
        }
        if (request.endMs > sourceDurationMs + 1000L) {
            throw IllegalArgumentException("종료 시간이 음원 전체 길이를 초과합니다.")
        }

        val effectiveEndMs = request.endMs.coerceAtMost(sourceDurationMs)
        if (effectiveEndMs - request.startMs < MIN_OUTPUT_DURATION_MS) {
            throw IllegalArgumentException("편집 후 음원 길이는 최소 0.5초 이상이어야 합니다.")
        }
        if (request.fadeInMs + request.fadeOutMs > effectiveEndMs - request.startMs) {
            throw IllegalArgumentException("페이드 인과 페이드 아웃 시간의 합이 선택된 구간 길이보다 길 수 없습니다.")
        }

        val isFullRange = request.startMs <= 20L && effectiveEndMs >= sourceDurationMs - 50L
        val isNeutralAudio = abs(request.gainDb) <= 0.01 &&
            request.fadeInMs == 0L &&
            request.fadeOutMs == 0L

        if (request.saveMode == AudioEditSaveMode.OVERWRITE && isFullRange && isNeutralAudio) {
            throw IllegalArgumentException("변경된 편집 내용이 없습니다.")
        }

        return effectiveEndMs
    }

    private fun validateStorageQuotas(userId: Long, incomingBytes: Long) {
        val totalUsed = musicFileRepository.sumTotalFileSize()
        if (totalUsed + incomingBytes > systemMaxBytes) {
            throw IllegalStateException("시스템 전체 스토리지 한도에 도달하여 저장할 수 없습니다.")
        }
        val userUsed = musicFileRepository.sumFileSizeByUserId(userId)
        if (userUsed + incomingBytes > perUserMaxBytes) {
            throw IllegalStateException("개인 스토리지 허용 한도(2GB)를 초과하여 저장할 수 없습니다.")
        }
    }

    private fun resolveExtension(fileName: String): String {
        val ext = fileName.substringAfterLast('.', "mp3").lowercase()
        return if (ext in setOf("mp3", "m4a", "aac", "flac", "wav", "ogg")) ext else "mp3"
    }

    private fun pruneExpiredJobs() {
        val cutoff = Instant.now().minus(JOB_RETENTION)
        editJobs.entries.removeIf { (_, value) ->
            value.status in listOf(AudioEditJobStatus.COMPLETED, AudioEditJobStatus.FAILED) &&
                value.createdAt.isBefore(cutoff)
        }
    }

    private fun readCachedWaveform(cacheKey: String): CachedWaveformPayload? {
        return waveformCache.getIfPresent(cacheKey)
    }

    private fun writeCachedWaveform(cacheKey: String, payload: CachedWaveformPayload) {
        waveformCache.put(cacheKey, payload)
    }

    private fun safeDeleteOldStorageObject(key: String) {
        try {
            storageService.delete(key)
        } catch (e: Exception) {
            logger.warn("R2 오브젝트 정리 중 오류 (key={}): {}", key, e.message)
        }
    }
}
