package com.musichub.backend.global.security

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import com.github.benmanes.caffeine.cache.Expiry
import org.springframework.stereotype.Service
import java.time.Duration
import java.time.Instant

@Service
class TokenBlacklistService(
    private val jwtProvider: JwtProvider
) {
    companion object {
        private const val MAX_BLACKLIST_SIZE = 100_000L
    }

    private val blacklistCache: Cache<String, Instant> = Caffeine.newBuilder()
        .maximumSize(MAX_BLACKLIST_SIZE)
        .expireAfter(object : Expiry<String, Instant> {
            override fun expireAfterCreate(key: String, value: Instant, currentTime: Long): Long {
                return maxOf(0L, Duration.between(Instant.now(), value).toNanos())
            }

            override fun expireAfterUpdate(
                key: String,
                value: Instant,
                currentTime: Long,
                currentDuration: Long
            ): Long {
                return maxOf(0L, Duration.between(Instant.now(), value).toNanos())
            }

            override fun expireAfterRead(
                key: String,
                value: Instant,
                currentTime: Long,
                currentDuration: Long
            ): Long = currentDuration
        })
        .build()

    fun blacklistToken(accessToken: String?, ttl: Duration?) {
        if (accessToken.isNullOrBlank() || ttl == null || ttl.isNegative || ttl.isZero) return
        val tokenHash = jwtProvider.hashToken(accessToken)
        blacklistCache.put(tokenHash, Instant.now().plus(ttl))
    }

    fun isBlacklisted(accessToken: String?): Boolean {
        if (accessToken.isNullOrBlank()) return false
        val tokenHash = jwtProvider.hashToken(accessToken)
        val expiresAt = blacklistCache.getIfPresent(tokenHash) ?: return false
        if (Instant.now().isAfter(expiresAt)) {
            blacklistCache.invalidate(tokenHash)
            return false
        }
        return true
    }
}
