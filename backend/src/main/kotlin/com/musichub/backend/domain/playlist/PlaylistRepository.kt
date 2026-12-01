package com.musichub.backend.domain.playlist

import org.springframework.data.jpa.repository.JpaRepository
import java.util.Optional

interface PlaylistRepository : JpaRepository<Playlist, Long> {
    fun findAllByUserIdOrderByUpdatedAtDescIdDesc(userId: Long): List<Playlist>

    fun findByIdAndUserId(id: Long, userId: Long): Optional<Playlist>
}
