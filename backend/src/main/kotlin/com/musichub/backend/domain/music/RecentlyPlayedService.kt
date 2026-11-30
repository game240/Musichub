package com.musichub.backend.domain.music

import com.musichub.backend.domain.storage.StorageService
import org.slf4j.LoggerFactory
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

@Service
class RecentlyPlayedService(
    private val stringRedisTemplate: StringRedisTemplate,
    private val musicFileRepository: MusicFileRepository,
    private val storageService: StorageService
) {
    private val log = LoggerFactory.getLogger(RecentlyPlayedService::class.java)

    companion object {
        private const val RECENT_TRACKS_KEY_PREFIX = "user:recent:tracks:"
        private const val MAX_RECENT_TRACKS = 30L
    }

    private fun redisKey(userId: Long): String = "$RECENT_TRACKS_KEY_PREFIX$userId"

    private fun toDto(file: MusicFile): MusicFileDto {
        val artworkUrl = file.artworkStorageKey?.let { storageService.generatePresignedGetUrl(it) }
        return MusicFileDto.from(file, artworkUrl)
    }

    @Transactional
    fun recordPlay(userId: Long, trackId: Long) {
        val key = redisKey(userId)
        val nowScore = System.currentTimeMillis().toDouble()

        // 1. Redis ZSET 등록 (score: timestamp, member: trackId)
        try {
            stringRedisTemplate.opsForZSet().add(key, trackId.toString(), nowScore)

            // 최신 30개만 유지 (오래된 항목 슬라이딩 윈도우 제거)
            val totalCount = stringRedisTemplate.opsForZSet().zCard(key) ?: 0L
            if (totalCount > MAX_RECENT_TRACKS) {
                stringRedisTemplate.opsForZSet().removeRange(key, 0L, totalCount - MAX_RECENT_TRACKS - 1L)
            }
        } catch (e: Exception) {
            log.error("Failed to record recently played track to Redis for user $userId, track $trackId", e)
        }

        // 2. PostgreSQL 영구 반영 (MusicFile.playCount++, lastPlayedAt = now)
        val musicFile = musicFileRepository.findByIdAndUserId(trackId, userId).orElse(null)
        if (musicFile != null && musicFile.status == MusicFileStatus.ACTIVE) {
            musicFile.incrementPlayCount()
            musicFileRepository.save(musicFile)
        }
    }

    @Transactional(readOnly = true)
    fun getRecentlyPlayed(userId: Long, limit: Int = 20): List<MusicFileDto> {
        val key = redisKey(userId)
        val safeLimit = limit.coerceIn(1, 30)

        // 1. Redis ZSET 조회 (최신순 역순 슬라이싱)
        val trackIds = try {
            stringRedisTemplate.opsForZSet().reverseRange(key, 0L, (safeLimit - 1).toLong())
                ?.mapNotNull { it.toLongOrNull() }
        } catch (e: Exception) {
            log.error("Failed to read recently played tracks from Redis for user $userId", e)
            null
        }

        // 2. Redis 캐시 히트 시 DTO 조립 후 반환
        if (!trackIds.isNullOrEmpty()) {
            val files = musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = trackIds,
                userId = userId,
                status = MusicFileStatus.ACTIVE
            )
            val fileMap = files.associateBy { it.id }
            return trackIds.mapNotNull { fileMap[it]?.let { file -> toDto(file) } }
        }

        // 3. Redis 미스 시 PostgreSQL DB 폴백 조회
        val dbFiles = musicFileRepository.findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(
            userId = userId,
            status = MusicFileStatus.ACTIVE
        )

        if (dbFiles.isEmpty()) {
            return emptyList()
        }

        // 4. Redis에 자동 재적재 (Cache Warm-up)
        try {
            dbFiles.forEach { file ->
                val score = (file.lastPlayedAt?.toEpochMilli() ?: System.currentTimeMillis()).toDouble()
                stringRedisTemplate.opsForZSet().add(key, file.id.toString(), score)
            }
        } catch (e: Exception) {
            log.error("Failed to warm up recently played tracks to Redis for user $userId", e)
        }

        return dbFiles.take(safeLimit).map { toDto(it) }
    }
}
