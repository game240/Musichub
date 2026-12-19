package com.musichub.backend.domain.playlist

import com.musichub.backend.domain.music.MusicFileFields
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.music.TagSyncStatus
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.time.Instant
import java.util.Optional

interface PlaylistStatsProjection {
    val playlistId: Long
    val trackCount: Long
    val totalDurationMs: Long
}

data class PlaylistItemSummaryRow(
    val itemId: Long,
    val addedAt: Instant,
    override val id: Long,
    override val fileName: String,
    override val title: String?,
    override val artist: String?,
    override val album: String?,
    override val year: Int?,
    override val genre: String?,
    override val trackNumber: Int?,
    override val durationMs: Long?,
    override val fileSize: Long,
    override val artworkStorageKey: String?,
    override val playCount: Int,
    override val lastPlayedAt: Instant?,
    override val tagSyncStatus: TagSyncStatus,
    override val createdAt: Instant
) : MusicFileFields

interface PlaylistItemRepository : JpaRepository<PlaylistItem, Long> {
    @Query(
        """
        SELECT new com.musichub.backend.domain.playlist.PlaylistItemSummaryRow(
            pi.id,
            pi.addedAt,
            mf.id,
            mf.fileName,
            mf.title,
            mf.artist,
            mf.album,
            mf.year,
            mf.genre,
            mf.trackNumber,
            mf.durationMs,
            mf.fileSize,
            mf.artworkStorageKey,
            mf.playCount,
            mf.lastPlayedAt,
            mf.tagSyncStatus,
            mf.createdAt
        )
        FROM PlaylistItem pi
        JOIN pi.musicFile mf
        WHERE pi.playlist.id = :playlistId
          AND mf.status = :status
        ORDER BY pi.position ASC, pi.id ASC
        """
    )
    fun findAllSummaryRowsByPlaylistIdAndStatusOrderByPosition(
        playlistId: Long,
        status: MusicFileStatus = MusicFileStatus.ACTIVE
    ): List<PlaylistItemSummaryRow>
    @Query(
        """
        SELECT pi
        FROM PlaylistItem pi
        JOIN FETCH pi.musicFile mf
        WHERE pi.playlist.id = :playlistId
        ORDER BY pi.position ASC, pi.id ASC
        """
    )
    fun findAllWithMusicFileByPlaylistIdOrderByPosition(playlistId: Long): List<PlaylistItem>

    @Query(
        """
        SELECT pi.playlist.id AS playlistId,
               COUNT(pi.id) AS trackCount,
               COALESCE(SUM(mf.durationMs), 0) AS totalDurationMs
        FROM PlaylistItem pi
        JOIN pi.musicFile mf
        WHERE pi.playlist.id IN :playlistIds
          AND mf.status = :status
        GROUP BY pi.playlist.id
        """
    )
    fun aggregateStatsByPlaylistIdsAndStatus(
        playlistIds: Collection<Long>,
        status: MusicFileStatus = MusicFileStatus.ACTIVE
    ): List<PlaylistStatsProjection>

    fun findByIdAndPlaylistId(id: Long, playlistId: Long): Optional<PlaylistItem>
}
