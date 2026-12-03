package com.musichub.backend.global.ratelimit

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import org.springframework.stereotype.Service
import java.time.Duration

@Service
class RateLimiterService {

    companion object {
        private const val MAX_RATE_LIMIT_KEYS = 50_000L
        private val CACHE_ACCESS_TTL = Duration.ofHours(1)
    }

    private data class RateLimitWindow(
        val count: Long,
        val expiresAtNanos: Long
    )

    private val windows: Cache<String, RateLimitWindow> = Caffeine.newBuilder()
        .maximumSize(MAX_RATE_LIMIT_KEYS)
        .expireAfterAccess(CACHE_ACCESS_TTL)
        .build()

    /**
     * Checks if a request is allowed under the rate limit.
     * @param key Cache key for the rate limit bucket (e.g. "ratelimit:presigned:$userId")
     * @param maxRequests Maximum allowed requests within the given duration
     * @param window Time window duration
     * @return true if within limit, false if limit exceeded
     */
    fun tryAcquire(key: String, maxRequests: Long, window: Duration): Boolean {
        if (window.isNegative || window.isZero) return true
        val now = System.nanoTime()
        val windowNanos = window.toNanos()
        val updated = windows.asMap().compute(key) { _, existing ->
            if (existing == null || now >= existing.expiresAtNanos) {
                RateLimitWindow(count = 1L, expiresAtNanos = now + windowNanos)
            } else {
                existing.copy(count = existing.count + 1L)
            }
        }
        return (updated?.count ?: 1L) <= maxRequests
    }

    /**
     * Resets rate limit for a key (useful for tests or admin overrides).
     */
    fun reset(key: String) {
        windows.invalidate(key)
    }
}
