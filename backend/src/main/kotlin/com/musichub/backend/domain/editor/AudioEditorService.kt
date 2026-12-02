package com.musichub.backend.domain.editor

import com.fasterxml.jackson.databind.ObjectMapper
import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileDto
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileService
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.music.TagSyncStatus
import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.domain.user.UserRepository
import com.musichub.backend.global.exception.RateLimitExceededException
import com.musichub.backend.global.ratelimit.RateLimiterService
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionOperations
import java.io.ByteArrayInputStream
import java.io.File
import java.nio.file.Files
import java.time.Duration
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import kotlin.math.abs

enum class AudioEditSaveMode {
    OVERWRITE,
    COPY
}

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
    val normalize: Boolean = false,
    val fadeInMs: Long = 0L,
    val fadeOutMs: Long = 0L,
    val saveMode: AudioEditSaveMode = AudioEditSaveMode.COPY,
    val copyTitle: String? = null
)

data class AudioEditResponse(
    val musicFile: MusicFileDto,
    val saveMode: AudioEditSaveMode,
    val storageDeltaBytes: Long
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
    private val stringRedisTemplate: StringRedisTemplate,
    private val objectMapper: ObjectMapper,
    private val transactionOperations: TransactionOperations = TransactionOperations.withoutTransaction(),
    @Value("\${musichub.storage.quota.system-max-bytes}") private val systemMaxBytes: Long,
    @Value("\${musichub.storage.quota.per-user-max-bytes}") private val perUserMaxBytes: Long
) {

    private val logger = LoggerFactory.getLogger(javaClass)
    private val activeUserEdits = ConcurrentHashMap.newKeySet<Long>()
    private val renderSemaphore = Semaphore(2)

    companion object {
        private const val DEFAULT_WAVEFORM_SAMPLES = 240
        private const val MIN_WAVEFORM_SAMPLES = 60
        private const val MAX_WAVEFORM_SAMPLES = 480
        private val WAVEFORM_CACHE_TTL = Duration.ofHours(24)
        private const val MIN_OUTPUT_DURATION_MS = 500L
        private const val MIN_GAIN_DB = -20.0
        private const val MAX_GAIN_DB = 12.0
        private const val MAX_FADE_MS = 5000L
        private const val EDIT_RATE_LIMIT_MAX = 15L
        private val EDIT_RATE_LIMIT_WINDOW = Duration.ofMinutes(10)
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

    fun editAudio(userId: Long, musicFileId: Long, request: AudioEditRequest): AudioEditResponse {
        validateBasicRequest(request)

        val allowed = rateLimiterService.tryAcquire(
            key = "ratelimit:audio-edit:$userId",
            maxRequests = EDIT_RATE_LIMIT_MAX,
            window = EDIT_RATE_LIMIT_WINDOW
        )
        if (!allowed) {
            throw RateLimitExceededException("음원 편집 요청 횟수 제한(10분당 ${EDIT_RATE_LIMIT_MAX}회)을 초과했습니다. 잠시 후 다시 시도해 주세요.")
        }

        val sourceFile = musicFileRepository.findByIdAndUserId(musicFileId, userId)
            .filter { it.status == MusicFileStatus.ACTIVE }
            .orElseThrow { NoSuchElementException("음악 파일을 찾을 수 없습니다.") }

        if (sourceFile.tagSyncStatus == TagSyncStatus.SYNCING) {
            throw IllegalStateException("현재 태그 동기화가 진행 중인 음원은 편집할 수 없습니다. 잠시 후 다시 시도해 주세요.")
        }

        if (!activeUserEdits.add(userId)) {
            throw IllegalStateException("이미 다른 음원을 편집 처리 중입니다. 완료 후 다시 시도해 주세요.")
        }

        var semaphoreAcquired = false
        val tempDir = Files.createTempDirectory("musichub-edit-$musicFileId-").toFile()
        val uploadedKeys = mutableListOf<String>()

        try {
            semaphoreAcquired = renderSemaphore.tryAcquire(30, TimeUnit.SECONDS)
            if (!semaphoreAcquired) {
                throw IllegalStateException("현재 서버의 음원 편집 작업이 많습니다. 잠시 후 다시 시도해 주세요.")
            }

            val extension = resolveExtension(sourceFile.fileName)
            val inputFile = File(tempDir, "input.$extension")
            val outputFile = File(tempDir, "output.$extension")

            storageService.getObject(sourceFile.storageKey).use { input ->
                inputFile.outputStream().use { out -> input.copyTo(out) }
            }

            val probeInfo = audioEditorEngine.probeAudio(inputFile)
            val effectiveEndMs = validateAgainstSourceDuration(request, probeInfo.durationMs)

            val renderOptions = AudioEditRenderOptions(
                startMs = request.startMs,
                endMs = effectiveEndMs,
                gainDb = request.gainDb,
                normalize = request.normalize,
                fadeInMs = request.fadeInMs,
                fadeOutMs = request.fadeOutMs
            )

            val rendered = audioEditorEngine.renderEditedAudio(
                inputFile = inputFile,
                outputFile = outputFile,
                extension = extension,
                options = renderOptions,
                sourceSampleRate = probeInfo.sampleRate
            )

            val newStorageKey = "users/$userId/audio/${UUID.randomUUID()}.$extension"
            outputFile.inputStream().use { stream ->
                storageService.upload(newStorageKey, stream, rendered.fileSize, sourceFile.mimeType)
            }
            uploadedKeys.add(newStorageKey)

            return when (request.saveMode) {
                AudioEditSaveMode.OVERWRITE -> {
                    val result = persistOverwrite(
                        userId = userId,
                        musicFileId = musicFileId,
                        expectedOldKey = sourceFile.storageKey,
                        newStorageKey = newStorageKey,
                        rendered = rendered
                    )
                    // DB updated successfully: do not rollback newStorageKey, delete old key instead
                    uploadedKeys.remove(newStorageKey)
                    safeDeleteOldStorageObject(result.oldStorageKey)
                    AudioEditResponse(
                        musicFile = result.dto,
                        saveMode = AudioEditSaveMode.OVERWRITE,
                        storageDeltaBytes = result.deltaBytes
                    )
                }

                AudioEditSaveMode.COPY -> {
                    val clonedArtwork = duplicateArtworkIfPresent(
                        userId = userId,
                        artworkKey = sourceFile.artworkStorageKey,
                        artworkMimeType = sourceFile.artworkMimeType,
                        uploadedKeys = uploadedKeys
                    )

                    val savedDto = persistCopy(
                        userId = userId,
                        sourceFileId = musicFileId,
                        request = request,
                        extension = extension,
                        newStorageKey = newStorageKey,
                        rendered = rendered,
                        clonedArtworkKey = clonedArtwork?.first,
                        clonedArtworkMime = clonedArtwork?.second
                    )
                    uploadedKeys.clear()
                    AudioEditResponse(
                        musicFile = savedDto,
                        saveMode = AudioEditSaveMode.COPY,
                        storageDeltaBytes = rendered.fileSize
                    )
                }
            }
        } catch (e: Exception) {
            uploadedKeys.forEach { key ->
                safeDeleteOldStorageObject(key)
            }
            throw e
        } finally {
            if (semaphoreAcquired) {
                renderSemaphore.release()
            }
            activeUserEdits.remove(userId)
            tempDir.deleteRecursively()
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

            if (latestFile.tagSyncStatus == TagSyncStatus.SYNCING) {
                throw IllegalStateException("현재 태그 동기화가 진행 중인 음원은 덮어쓸 수 없습니다.")
            }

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
        userId: Long,
        artworkKey: String?,
        artworkMimeType: String?,
        uploadedKeys: MutableList<String>
    ): Pair<String, String>? {
        if (artworkKey == null) return null
        return try {
            val artworkBytes = storageService.getObject(artworkKey).use { it.readAllBytes() }
            if (artworkBytes.isEmpty()) return null

            val artExt = if (artworkMimeType?.contains("png", ignoreCase = true) == true) "png" else "jpg"
            val newArtKey = "users/$userId/artwork/${UUID.randomUUID()}.$artExt"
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
            !request.normalize &&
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

    private fun readCachedWaveform(cacheKey: String): CachedWaveformPayload? {
        return try {
            val raw = stringRedisTemplate.opsForValue().get(cacheKey) ?: return null
            objectMapper.readValue(raw, CachedWaveformPayload::class.java)
        } catch (e: Exception) {
            logger.warn("Redis 파형 캐시 조회 실패 (key={}): {}", cacheKey, e.message)
            null
        }
    }

    private fun writeCachedWaveform(cacheKey: String, payload: CachedWaveformPayload) {
        try {
            val json = objectMapper.writeValueAsString(payload)
            stringRedisTemplate.opsForValue().set(cacheKey, json, WAVEFORM_CACHE_TTL)
        } catch (e: Exception) {
            logger.warn("Redis 파형 캐시 저장 실패 (key={}): {}", cacheKey, e.message)
        }
    }

    private fun safeDeleteOldStorageObject(key: String) {
        try {
            storageService.delete(key)
        } catch (e: Exception) {
            logger.warn("R2 오브젝트 정리 중 오류 (key={}): {}", key, e.message)
        }
    }
}
