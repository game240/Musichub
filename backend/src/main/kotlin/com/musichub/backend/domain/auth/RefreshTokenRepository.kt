package com.musichub.backend.domain.auth

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.Instant
import java.util.Optional

interface RefreshTokenRepository : JpaRepository<RefreshToken, Long> {
    @Query("SELECT rt FROM RefreshToken rt JOIN FETCH rt.user WHERE rt.tokenHash = :tokenHash")
    fun findByTokenHash(@Param("tokenHash") tokenHash: String): Optional<RefreshToken>

    @Modifying
    @Query("UPDATE RefreshToken r SET r.revokedAt = :now WHERE r.user.id = :userId AND r.revokedAt IS NULL")
    fun revokeAllByUserId(userId: Long, now: Instant = Instant.now())

    @Modifying
    @Query(
        """
        DELETE FROM RefreshToken r
        WHERE r.expiresAt < :expiredBefore
           OR (r.revokedAt IS NOT NULL AND r.revokedAt < :revokedBefore)
        """
    )
    fun deleteExpiredOrRevokedBefore(
        @Param("expiredBefore") expiredBefore: Instant,
        @Param("revokedBefore") revokedBefore: Instant
    ): Int
}
