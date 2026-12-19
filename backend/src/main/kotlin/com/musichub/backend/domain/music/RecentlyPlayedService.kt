package com.musichub.backend.domain.music

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import com.musichub.backend.domain.storage.StorageService
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Duration

@Service
class RecentlyPlayedService(
    private val musicFileRepository: MusicFileRepository,
    private val musicFileSummaryRepository: MusicFileSummaryRepository,
    private val storageService: StorageService
) {
    companion object {
        private const val MAX_RECENT_TRACKS = 30
        private const val MAX_CACHED_USERS = 5_000L
        private val RECENT_CACHE_TTL = Duration.ofHours(6)
    }

    // Stores ordered (newest -> oldest) recent trackIds per userId when cache is warm
    private val recentCache: Cache<Long, List<Long>> = Caffeine.newBuilder()
        .maximumSize(MAX_CACHED_USERS)
        .expireAfterAccess(RECENT_CACHE_TTL)
        .build()

    private fun toDto(fields: MusicFileFields): MusicFileDto {
        val artworkUrl = fields.artworkStorageKey?.let { storageService.generatePresignedGetUrl(it) }
        return MusicFileDto.from(fields, artworkUrl)
    }

    @Transactional
    fun recordPlay(userId: Long, trackId: Long) {
        // 1. PostgreSQL 영구 반영 (MusicFile.playCount++, lastPlayedAt = now)
        val musicFile = musicFileRepository.findByIdAndUserId(trackId, userId).orElse(null)
        if (musicFile != null && musicFile.status == MusicFileStatus.ACTIVE) {
            musicFile.incrementPlayCount()
            musicFileRepository.save(musicFile)

            // 2. 이미 워밍업된 캐시가 있는 경우에만 인메모리 최신순 리스트 갱신 (콜드 스타트 시 부분 캐시 방지)
            recentCache.asMap().computeIfPresent(userId) { _, existing ->
                (listOf(trackId) + existing.filter { it != trackId }).take(MAX_RECENT_TRACKS)
            }
        }
    }

    @Transactional(readOnly = true)
    fun getRecentlyPlayed(userId: Long, limit: Int = 20): List<MusicFileDto> {
        val safeLimit = limit.coerceIn(1, MAX_RECENT_TRACKS)

        // 1. Caffeine 캐시 조회
        val cachedIds = recentCache.getIfPresent(userId)
        if (!cachedIds.isNullOrEmpty()) {
            val targetIds = cachedIds.take(safeLimit)
            val files = musicFileSummaryRepository.findAllByIdInAndUserIdAndStatus(
                ids = targetIds,
                userId = userId,
                status = MusicFileStatus.ACTIVE
            )
            val fileMap = files.associateBy { it.id }
            return targetIds.mapNotNull { fileMap[it]?.let { file -> toDto(file) } }
        }

        // 2. 캐시 미스 시 PostgreSQL DB 조회
        val dbFiles = musicFileSummaryRepository.findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(
            userId = userId,
            status = MusicFileStatus.ACTIVE
        )

        if (dbFiles.isEmpty()) {
            return emptyList()
        }

        // 3. Caffeine 캐시에 워밍업
        recentCache.put(userId, dbFiles.map { it.id }.take(MAX_RECENT_TRACKS))

        return dbFiles.take(safeLimit).map { toDto(it) }
    }
}
