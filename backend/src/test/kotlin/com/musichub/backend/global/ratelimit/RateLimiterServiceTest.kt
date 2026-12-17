package com.musichub.backend.global.ratelimit

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import java.time.Duration

class RateLimiterServiceTest {

    private lateinit var rateLimiterService: RateLimiterService

    @BeforeEach
    fun setUp() {
        rateLimiterService = RateLimiterService()
    }

    @Test
    fun `tryAcquire allows requests up to maxRequests and blocks excess`() {
        val key = "ratelimit:presigned:1"
        val window = Duration.ofMinutes(1)

        repeat(3) {
            assertTrue(rateLimiterService.tryAcquire(key, maxRequests = 3, window = window))
        }
        assertFalse(rateLimiterService.tryAcquire(key, maxRequests = 3, window = window))
    }

    @Test
    fun `tryAcquire resets counter after window elapses`() {
        val key = "ratelimit:presigned:2"
        val window = Duration.ofMillis(40)

        assertTrue(rateLimiterService.tryAcquire(key, maxRequests = 1, window = window))
        assertFalse(rateLimiterService.tryAcquire(key, maxRequests = 1, window = window))

        Thread.sleep(60)
        assertTrue(rateLimiterService.tryAcquire(key, maxRequests = 1, window = window))
    }

    @Test
    fun `reset clears the rate limit key`() {
        val key = "ratelimit:presigned:3"
        val window = Duration.ofMinutes(1)

        assertTrue(rateLimiterService.tryAcquire(key, maxRequests = 1, window = window))
        assertFalse(rateLimiterService.tryAcquire(key, maxRequests = 1, window = window))

        rateLimiterService.reset(key)
        assertTrue(rateLimiterService.tryAcquire(key, maxRequests = 1, window = window))
    }

    @Test
    fun `tryAcquireWithStatus and getQuotaStatus track remaining and resetAfterSeconds`() {
        val key = "ratelimit:lyrics:10"
        val window = Duration.ofMinutes(5)

        val initial = rateLimiterService.getQuotaStatus(key, maxRequests = 2, window = window)
        assertEquals(2L, initial.remaining)
        assertEquals(2L, initial.limit)
        assertEquals(0L, initial.resetAfterSeconds)

        val first = rateLimiterService.tryAcquireWithStatus(key, maxRequests = 2, window = window)
        assertTrue(first.allowed)
        assertEquals(1L, first.quota.remaining)
        assertTrue(first.quota.resetAfterSeconds in 1L..300L)

        val second = rateLimiterService.tryAcquireWithStatus(key, maxRequests = 2, window = window)
        assertTrue(second.allowed)
        assertEquals(0L, second.quota.remaining)

        val third = rateLimiterService.tryAcquireWithStatus(key, maxRequests = 2, window = window)
        assertFalse(third.allowed)
        assertEquals(0L, third.quota.remaining)
        assertTrue(third.quota.resetAfterSeconds >= 1L)
    }
}
