package com.musichub.backend.domain.playback

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.Instant

interface PlaybackStateRepository : JpaRepository<PlaybackState, Long> {

    @Modifying
    @Query(
        "UPDATE PlaybackState p SET p.currentPositionMs = :positionMs, p.updatedAt = :updatedAt WHERE p.userId = :userId"
    )
    fun updatePosition(
        @Param("userId") userId: Long,
        @Param("positionMs") positionMs: Long,
        @Param("updatedAt") updatedAt: Instant
    ): Int
}
