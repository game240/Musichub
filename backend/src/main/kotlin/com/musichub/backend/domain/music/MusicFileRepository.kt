package com.musichub.backend.domain.music

import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.util.Optional

interface ArtistAlbumSuggestion {
    val artist: String?
    val album: String?
}

interface MusicFileStreamTarget {
    val storageKey: String
    val durationMs: Long?
}

interface RecentArtworkTarget {
    val id: Long
}

interface MusicFileRepository : JpaRepository<MusicFile, Long> {
    fun findByIdAndUserId(id: Long, userId: Long): Optional<MusicFile>

    @Query(
        """
        SELECT m.storageKey AS storageKey, m.durationMs AS durationMs
        FROM MusicFile m
        WHERE m.id = :id AND m.user.id = :userId
        """
    )
    fun findStreamingTargetByIdAndUserId(id: Long, userId: Long): Optional<MusicFileStreamTarget>

    fun findAllByIdInAndUserIdAndStatus(
        ids: Collection<Long>,
        userId: Long,
        status: MusicFileStatus
    ): List<MusicFile>

    @Query("SELECT COALESCE(SUM(m.fileSize), 0) FROM MusicFile m WHERE m.user.id = :userId")
    fun sumFileSizeByUserId(userId: Long): Long

    @Query("SELECT COALESCE(SUM(m.fileSize), 0) FROM MusicFile m")
    fun sumTotalFileSize(): Long

    fun countByUserIdAndStatus(userId: Long, status: MusicFileStatus): Long

    @Query(
        """
        SELECT m.id AS id
        FROM MusicFile m
        WHERE m.user.id = :userId
          AND m.status = :status
          AND m.artworkStorageKey IS NOT NULL
        ORDER BY m.createdAt DESC
        """
    )
    fun findRecentArtworkTargets(
        userId: Long,
        status: MusicFileStatus,
        pageable: Pageable
    ): List<RecentArtworkTarget>

    @Query("SELECT m.user.id, COUNT(m) FROM MusicFile m WHERE m.status = :status AND m.user.id IN :userIds GROUP BY m.user.id")
    fun countTracksByUserIdsAndStatus(userIds: Collection<Long>, status: MusicFileStatus): List<Array<Any>>

    @Query(
        """
        SELECT DISTINCT NULLIF(TRIM(m.artist), '') AS artist,
                        NULLIF(TRIM(m.album), '') AS album
        FROM MusicFile m
        WHERE m.user.id = :userId
          AND m.status = :status
          AND (
              (m.artist IS NOT NULL AND TRIM(m.artist) != '')
              OR (m.album IS NOT NULL AND TRIM(m.album) != '')
          )
        """
    )
    fun findDistinctArtistAndAlbumSuggestions(
        userId: Long,
        status: MusicFileStatus = MusicFileStatus.ACTIVE
    ): List<ArtistAlbumSuggestion>

    @Query(
        """
        SELECT m FROM MusicFile m
        JOIN FETCH m.user u
        WHERE m.status = com.musichub.backend.domain.music.MusicFileStatus.DELETED
           OR m.storageKey LIKE CONCAT('users/', CONCAT(CAST(u.id AS String), '/%'))
           OR (m.artworkStorageKey IS NOT NULL AND m.artworkStorageKey LIKE CONCAT('users/', CONCAT(CAST(u.id AS String), '/%')))
        ORDER BY m.id ASC
        """
    )
    fun findLegacyOrDeletedStorageCandidates(pageable: Pageable): List<MusicFile>
}
