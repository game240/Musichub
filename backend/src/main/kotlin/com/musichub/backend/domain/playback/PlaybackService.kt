package com.musichub.backend.domain.playback

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import com.musichub.backend.domain.music.MusicFileDto
import com.musichub.backend.domain.music.MusicFileFields
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.music.MusicFileSummaryRepository
import com.musichub.backend.domain.storage.StorageService
import jakarta.annotation.PreDestroy
import org.slf4j.LoggerFactory
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionOperations
import java.time.Duration
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap

@Service
class PlaybackService(
    private val playbackStateRepository: PlaybackStateRepository,
    private val musicFileSummaryRepository: MusicFileSummaryRepository,
    private val storageService: StorageService,
    private val transactionOperations: TransactionOperations = TransactionOperations.withoutTransaction()
) {

    private val log = LoggerFactory.getLogger(PlaybackService::class.java)

    private data class DirtyPlaybackEntry(
        val session: PlaybackSessionData,
        val requiresFullSave: Boolean
    )

    private val sessionCache: Cache<Long, PlaybackSessionData> = Caffeine.newBuilder()
        .maximumSize(MAX_SESSION_CACHE_SIZE)
        .expireAfterAccess(SESSION_CACHE_TTL)
        .build()

    // Kept outside Caffeine so size/TTL eviction never discards un-flushed timeline positions
    private val dirtySessions = ConcurrentHashMap<Long, DirtyPlaybackEntry>()

    companion object {
        private const val MAX_SESSION_CACHE_SIZE = 10_000L
        private val SESSION_CACHE_TTL = Duration.ofDays(1)
    }

    private fun toDto(fields: MusicFileFields): MusicFileDto {
        val artworkUrl = fields.artworkStorageKey?.let { storageService.generatePresignedGetUrl(it) }
        return MusicFileDto.from(fields, artworkUrl)
    }

    private fun loadFromDatabase(userId: Long): PlaybackSessionData? {
        val dbState = playbackStateRepository.findById(userId).orElse(null) ?: return null
        val migrated = PlaybackSessionData(
            currentTrackId = dbState.currentTrackId,
            queueTrackIds = dbState.queueTrackIds,
            shuffledTrackIds = dbState.shuffledTrackIds,
            queueIndex = dbState.queueIndex,
            isShuffle = dbState.isShuffle,
            repeatMode = dbState.repeatMode,
            currentPositionMs = dbState.currentPositionMs,
            updatedAt = dbState.updatedAt.toEpochMilli()
        )
        sessionCache.put(userId, migrated)
        return migrated
    }

    private fun saveToDatabaseOrThrow(userId: Long, session: PlaybackSessionData) {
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
        state.updatedAt = Instant.ofEpochMilli(session.updatedAt)
        playbackStateRepository.save(state)
    }

    private fun saveToDatabase(userId: Long, session: PlaybackSessionData): Boolean {
        return try {
            transactionOperations.executeWithoutResult {
                saveToDatabaseOrThrow(userId, session)
            }
            true
        } catch (e: Exception) {
            log.error("Failed to persist structural playback state to DB for user $userId", e)
            false
        }
    }

    private fun markDirty(userId: Long, session: PlaybackSessionData, requiresFullSave: Boolean) {
        dirtySessions.compute(userId) { _, existing ->
            val needFull = requiresFullSave || (existing?.requiresFullSave == true)
            DirtyPlaybackEntry(session = session, requiresFullSave = needFull)
        }
    }

    @Transactional(readOnly = true)
    fun getPlaybackState(userId: Long): PlaybackStateResponse {
        val sessionData = dirtySessions[userId]?.session
            ?: sessionCache.getIfPresent(userId)
            ?: loadFromDatabase(userId)

        if (sessionData == null) {
            return PlaybackStateResponse(
                currentTrackId = null,
                queueTrackIds = emptyList(),
                shuffledTrackIds = emptyList(),
                tracks = emptyList(),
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
                currentTrackId = null,
                queueTrackIds = emptyList(),
                shuffledTrackIds = emptyList(),
                tracks = emptyList(),
                queueIndex = sessionData.queueIndex,
                isShuffle = sessionData.isShuffle,
                repeatMode = sessionData.repeatMode,
                currentPositionMs = sessionData.currentPositionMs
            )
        }

        val musicFiles = musicFileSummaryRepository.findAllByIdInAndUserIdAndStatus(
            ids = allTrackIds,
            userId = userId,
            status = MusicFileStatus.ACTIVE
        )
        val fileMap = musicFiles.associateBy { it.id }

        val activeQueueIds = sessionData.queueTrackIds.filter { fileMap.containsKey(it) }
        val activeShuffledIds = sessionData.shuffledTrackIds.filter { fileMap.containsKey(it) }
        val activeCurrentTrackId = sessionData.currentTrackId?.takeIf { fileMap.containsKey(it) }

        val uniqueTracks = buildList {
            val seenIds = HashSet<Long>(fileMap.size)
            for (id in activeQueueIds) {
                if (seenIds.add(id)) {
                    fileMap[id]?.let { add(toDto(it)) }
                }
            }
            for (id in activeShuffledIds) {
                if (seenIds.add(id)) {
                    fileMap[id]?.let { add(toDto(it)) }
                }
            }
            if (activeCurrentTrackId != null && seenIds.add(activeCurrentTrackId)) {
                fileMap[activeCurrentTrackId]?.let { add(toDto(it)) }
            }
        }

        return PlaybackStateResponse(
            currentTrackId = activeCurrentTrackId,
            queueTrackIds = activeQueueIds,
            shuffledTrackIds = activeShuffledIds,
            tracks = uniqueTracks,
            queueIndex = sessionData.queueIndex,
            isShuffle = sessionData.isShuffle,
            repeatMode = sessionData.repeatMode,
            currentPositionMs = sessionData.currentPositionMs
        )
    }

    fun updatePlaybackState(userId: Long, request: UpdatePlaybackStateRequest): PlaybackSessionData {
        val currentSession = dirtySessions[userId]?.session
            ?: sessionCache.getIfPresent(userId)
            ?: loadFromDatabase(userId)

        val queueTrackIds = request.queueTrackIds
        val shuffledTrackIds = request.shuffledTrackIds

        val structuralChanged = currentSession == null ||
            currentSession.currentTrackId != request.currentTrackId ||
            currentSession.queueIndex != request.queueIndex ||
            currentSession.isShuffle != request.isShuffle ||
            currentSession.repeatMode != request.repeatMode ||
            currentSession.queueTrackIds != queueTrackIds ||
            currentSession.shuffledTrackIds != shuffledTrackIds

        val sessionData = PlaybackSessionData(
            currentTrackId = request.currentTrackId,
            queueTrackIds = queueTrackIds,
            shuffledTrackIds = shuffledTrackIds,
            queueIndex = request.queueIndex,
            isShuffle = request.isShuffle,
            repeatMode = request.repeatMode,
            currentPositionMs = request.currentPositionMs,
            updatedAt = System.currentTimeMillis()
        )

        sessionCache.put(userId, sessionData)

        if (structuralChanged) {
            if (saveToDatabase(userId, sessionData)) {
                dirtySessions.computeIfPresent(userId) { _, pending ->
                    if (pending.session.updatedAt <= sessionData.updatedAt) null else pending
                }
            } else {
                markDirty(userId, sessionData, requiresFullSave = true)
            }
        } else {
            markDirty(userId, sessionData, requiresFullSave = false)
        }

        return sessionData
    }

    @Scheduled(fixedDelay = 10_000)
    fun flushDirtyPositions() {
        val userIds = dirtySessions.keys.toList()
        for (userId in userIds) {
            val entry = dirtySessions[userId] ?: continue
            if (!dirtySessions.remove(userId, entry)) continue

            try {
                transactionOperations.executeWithoutResult {
                    if (entry.requiresFullSave) {
                        saveToDatabaseOrThrow(userId, entry.session)
                    } else {
                        val updated = playbackStateRepository.updatePosition(
                            userId = userId,
                            positionMs = entry.session.currentPositionMs,
                            updatedAt = Instant.ofEpochMilli(entry.session.updatedAt)
                        )
                        if (updated == 0) {
                            saveToDatabaseOrThrow(userId, entry.session)
                        }
                    }
                }
            } catch (e: Exception) {
                log.error("Failed to flush playback position to DB for user $userId", e)
                dirtySessions.compute(userId) { _, newer ->
                    when {
                        newer == null -> entry
                        entry.requiresFullSave && !newer.requiresFullSave -> newer.copy(requiresFullSave = true)
                        else -> newer
                    }
                }
            }
        }
    }

    @PreDestroy
    fun flushOnShutdown() {
        if (dirtySessions.isNotEmpty()) {
            log.info("Flushing {} pending playback positions before shutdown", dirtySessions.size)
            flushDirtyPositions()
        }
    }
}
