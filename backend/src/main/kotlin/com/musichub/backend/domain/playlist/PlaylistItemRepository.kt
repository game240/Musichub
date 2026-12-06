package com.musichub.backend.domain.playlist

import com.musichub.backend.domain.music.MusicFileStatus
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.util.Optional

interface PlaylistStatsProjection {
    val playlistId: Long
    val trackCount: Long
    val totalDurationMs: Long
}

interface PlaylistItemRepository : JpaRepository<PlaylistItem, Long> {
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
