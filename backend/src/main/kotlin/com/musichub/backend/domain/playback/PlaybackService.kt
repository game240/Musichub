package com.musichub.backend.domain.playback

import com.fasterxml.jackson.databind.ObjectMapper
import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileDto
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.storage.StorageService
import org.slf4j.LoggerFactory
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Duration
import java.time.Instant

@Service
class PlaybackService(
    private val playbackStateRepository: PlaybackStateRepository,
    private val musicFileRepository: MusicFileRepository,
    private val storageService: StorageService,
    private val stringRedisTemplate: StringRedisTemplate,
    private val objectMapper: ObjectMapper
) {
    private val log = LoggerFactory.getLogger(PlaybackService::class.java)

    companion object {
        private const val PLAYBACK_KEY_PREFIX = "player:state:"
        private val SESSION_TTL = Duration.ofDays(30)
    }

    private fun redisKey(userId: Long): String = "$PLAYBACK_KEY_PREFIX$userId"

    private fun toDto(file: MusicFile): MusicFileDto {
        val artworkUrl = file.artworkStorageKey?.let { storageService.generatePresignedGetUrl(it) }
        return MusicFileDto.from(file, artworkUrl)
    }

    private fun saveToRedis(userId: Long, session: PlaybackSessionData) {
        try {
            val json = objectMapper.writeValueAsString(session)
            stringRedisTemplate.opsForValue().set(redisKey(userId), json, SESSION_TTL)
        } catch (e: Exception) {
            log.error("Failed to save playback state to Redis for user $userId", e)
        }
    }

    private fun getFromRedis(userId: Long): PlaybackSessionData? {
        return try {
            val json = stringRedisTemplate.opsForValue().get(redisKey(userId))
            if (json != null) {
                objectMapper.readValue(json, PlaybackSessionData::class.java)
            } else {
                null
            }
        } catch (e: Exception) {
            log.error("Failed to read playback state from Redis for user $userId", e)
            null
        }
    }

    private fun saveToDatabase(userId: Long, session: PlaybackSessionData) {
        try {
            val state = playbackStateRepository.findById(userId).orElseGet {
                PlaybackState(userId = userId)
            }
            state.currentTrackId = session.currentTrackId
            state.queueTrackIds = session.queueTrackIds
            state.shuffledTrackIds = session.shuffledTrackIds
            state.queueIndex = session.queueIndex
            state.isShuffle = session.isShuffle
            state.repeatMode = session.repeatMode
            state.currentPositionMs = session.currentPositionMs
            state.updatedAt = Instant.now()
            playbackStateRepository.save(state)
        } catch (e: Exception) {
            log.error("Failed to persist structural playback state to DB for user $userId", e)
        }
    }

    @Transactional(readOnly = true)
    fun getPlaybackState(userId: Long): PlaybackStateResponse {
        val sessionData = getFromRedis(userId) ?: run {
            // Fallback to PostgreSQL when Redis expired (e.g. 30 days) or cold start
            val dbState = playbackStateRepository.findById(userId).orElse(null)
            if (dbState != null) {
                val migrated = PlaybackSessionData(
                    currentTrackId = dbState.currentTrackId,
                    queueTrackIds = dbState.queueTrackIds.distinct(),
                    shuffledTrackIds = dbState.shuffledTrackIds.distinct(),
                    queueIndex = dbState.queueIndex,
                    isShuffle = dbState.isShuffle,
                    repeatMode = dbState.repeatMode,
                    currentPositionMs = dbState.currentPositionMs,
                    updatedAt = dbState.updatedAt.toEpochMilli()
                )
                saveToRedis(userId, migrated)
                migrated
            } else {
                null
            }
        }

        if (sessionData == null) {
            return PlaybackStateResponse(
                currentTrack = null,
                queue = emptyList(),
                shuffledQueue = emptyList(),
                queueIndex = 0,
                isShuffle = false,
                repeatMode = "OFF",
                currentPositionMs = 0
            )
        }

        val allTrackIds = buildSet {
            addAll(sessionData.queueTrackIds)
            addAll(sessionData.shuffledTrackIds)
            sessionData.currentTrackId?.let { add(it) }
        }

        if (allTrackIds.isEmpty()) {
            return PlaybackStateResponse(
                currentTrack = null,
                queue = emptyList(),
                shuffledQueue = emptyList(),
                queueIndex = sessionData.queueIndex,
                isShuffle = sessionData.isShuffle,
                repeatMode = sessionData.repeatMode,
                currentPositionMs = sessionData.currentPositionMs
            )
        }

        val musicFiles = musicFileRepository.findAllByIdInAndUserIdAndStatus(
            ids = allTrackIds,
            userId = userId,
            status = MusicFileStatus.ACTIVE
        )
        val fileMap = musicFiles.associateBy { it.id }

        val queueDtos = sessionData.queueTrackIds.distinct().mapNotNull { fileMap[it]?.let { file -> toDto(file) } }
        val shuffledQueueDtos = sessionData.shuffledTrackIds.distinct().mapNotNull { fileMap[it]?.let { file -> toDto(file) } }
        val currentTrackDto = sessionData.currentTrackId?.let { fileMap[it]?.let { file -> toDto(file) } }

        return PlaybackStateResponse(
            currentTrack = currentTrackDto,
            queue = queueDtos,
            shuffledQueue = shuffledQueueDtos,
            queueIndex = sessionData.queueIndex,
            isShuffle = sessionData.isShuffle,
            repeatMode = sessionData.repeatMode,
            currentPositionMs = sessionData.currentPositionMs
        )
    }

    fun updatePlaybackState(userId: Long, request: UpdatePlaybackStateRequest): PlaybackSessionData {
        val currentRedisSession = getFromRedis(userId)
        val deduplicatedQueue = request.queueTrackIds.distinct()
        val deduplicatedShuffled = request.shuffledTrackIds.distinct()

        val structuralChanged = currentRedisSession == null ||
            currentRedisSession.currentTrackId != request.currentTrackId ||
            currentRedisSession.queueIndex != request.queueIndex ||
            currentRedisSession.isShuffle != request.isShuffle ||
            currentRedisSession.repeatMode != request.repeatMode ||
            currentRedisSession.queueTrackIds != deduplicatedQueue ||
            currentRedisSession.shuffledTrackIds != deduplicatedShuffled

        val sessionData = PlaybackSessionData(
            currentTrackId = request.currentTrackId,
            queueTrackIds = deduplicatedQueue,
            shuffledTrackIds = deduplicatedShuffled,
            queueIndex = request.queueIndex,
            isShuffle = request.isShuffle,
            repeatMode = request.repeatMode,
            currentPositionMs = request.currentPositionMs,
            updatedAt = System.currentTimeMillis()
        )

        // 1. Redis는 항상 초고속 갱신 (currentPositionMs 포함)
        saveToRedis(userId, sessionData)

        // 2. 곡 변경, 대기열 편집, 셔플/반복 모드 토글 등 구조적 변경 시에만 PostgreSQL에 영구 보관 (부하 차단)
        if (structuralChanged) {
            saveToDatabase(userId, sessionData)
        }

        return sessionData
    }
}
