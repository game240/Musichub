package com.musichub.backend.global.ratelimit

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import org.springframework.stereotype.Service
import java.time.Duration
import kotlin.math.ceil
import kotlin.math.max

data class RateLimitQuotaStatus(
    val remaining: Long,
    val limit: Long,
    val resetAfterSeconds: Long
)

data class RateLimitAcquireResult(
    val allowed: Boolean,
    val quota: RateLimitQuotaStatus
)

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
        return tryAcquireWithStatus(key, maxRequests, window).allowed
    }

    /**
     * Checks and consumes one quota unit, returning both whether it succeeded and current quota metadata.
     */
    fun tryAcquireWithStatus(key: String, maxRequests: Long, window: Duration): RateLimitAcquireResult {
        if (window.isNegative || window.isZero) {
            return RateLimitAcquireResult(
                allowed = true,
                quota = RateLimitQuotaStatus(remaining = maxRequests, limit = maxRequests, resetAfterSeconds = 0L)
            )
        }
        val now = System.nanoTime()
        val windowNanos = window.toNanos()
        val updated = windows.asMap().compute(key) { _, existing ->
            if (existing == null || now >= existing.expiresAtNanos) {
                RateLimitWindow(count = 1L, expiresAtNanos = now + windowNanos)
            } else {
                existing.copy(count = existing.count + 1L)
            }
        }!!
        val allowed = updated.count <= maxRequests
        val remaining = max(0L, maxRequests - updated.count)
        val resetAfterSeconds = computeResetSeconds(updated.expiresAtNanos - now)
        return RateLimitAcquireResult(
            allowed = allowed,
            quota = RateLimitQuotaStatus(
                remaining = remaining,
                limit = maxRequests,
                resetAfterSeconds = resetAfterSeconds
            )
        )
    }

    /**
     * Reads current remaining quota without consuming a request.
     */
    fun getQuotaStatus(key: String, maxRequests: Long, window: Duration): RateLimitQuotaStatus {
        if (window.isNegative || window.isZero) {
            return RateLimitQuotaStatus(remaining = maxRequests, limit = maxRequests, resetAfterSeconds = 0L)
        }
        val now = System.nanoTime()
        val existing = windows.getIfPresent(key)
        if (existing == null || now >= existing.expiresAtNanos) {
            return RateLimitQuotaStatus(remaining = maxRequests, limit = maxRequests, resetAfterSeconds = 0L)
        }
        val remaining = max(0L, maxRequests - existing.count)
        val resetAfterSeconds = computeResetSeconds(existing.expiresAtNanos - now)
        return RateLimitQuotaStatus(
            remaining = remaining,
            limit = maxRequests,
            resetAfterSeconds = resetAfterSeconds
        )
    }

    private fun computeResetSeconds(remainingNanos: Long): Long {
        if (remainingNanos <= 0L) return 0L
        return max(1L, ceil(remainingNanos / 1_000_000_000.0).toLong())
    }

    /**
     * Resets rate limit for a key (useful for tests or admin overrides).
     */
    fun reset(key: String) {
        windows.invalidate(key)
    }
}
