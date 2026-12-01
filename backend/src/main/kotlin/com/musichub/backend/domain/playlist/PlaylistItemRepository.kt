package com.musichub.backend.domain.playlist

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.util.Optional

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
        SELECT pi
        FROM PlaylistItem pi
        JOIN FETCH pi.musicFile mf
        WHERE pi.playlist.id IN :playlistIds
        ORDER BY pi.playlist.id ASC, pi.position ASC, pi.id ASC
        """
    )
    fun findAllWithMusicFileByPlaylistIds(playlistIds: Collection<Long>): List<PlaylistItem>

    fun findByIdAndPlaylistId(id: Long, playlistId: Long): Optional<PlaylistItem>
}
