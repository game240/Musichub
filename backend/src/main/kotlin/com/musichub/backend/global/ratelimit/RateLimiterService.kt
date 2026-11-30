package com.musichub.backend.global.ratelimit

import org.slf4j.LoggerFactory
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.stereotype.Service
import java.time.Duration

@Service
class RateLimiterService(
    private val stringRedisTemplate: StringRedisTemplate
) {
    private val log = LoggerFactory.getLogger(RateLimiterService::class.java)

    /**
     * Checks if a request is allowed under the rate limit.
     * @param key Redis key for the rate limit bucket (e.g. "ratelimit:presigned:$userId")
     * @param maxRequests Maximum allowed requests within the given duration
     * @param window Time window duration
     * @return true if within limit, false if limit exceeded
     */
    fun tryAcquire(key: String, maxRequests: Long, window: Duration): Boolean {
        return try {
            val count = stringRedisTemplate.opsForValue().increment(key) ?: 1L
            if (count == 1L) {
                stringRedisTemplate.expire(key, window)
            }
            count <= maxRequests
        } catch (e: Exception) {
            log.error("Rate limiter check failed for key: $key. Failing open.", e)
            true
        }
    }

    /**
     * Resets rate limit for a key (useful for tests or admin overrides).
     */
    fun reset(key: String) {
        try {
            stringRedisTemplate.delete(key)
        } catch (e: Exception) {
            log.error("Failed to reset rate limit key: $key", e)
        }
    }
}
