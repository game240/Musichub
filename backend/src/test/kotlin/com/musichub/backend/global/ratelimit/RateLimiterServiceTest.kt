package com.musichub.backend.global.ratelimit

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.BDDMockito.given
import org.mockito.Mockito.*
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.data.redis.core.ValueOperations
import java.time.Duration

class RateLimiterServiceTest {

    private lateinit var stringRedisTemplate: StringRedisTemplate
    @Suppress("UNCHECKED_CAST")
    private lateinit var valueOps: ValueOperations<String, String>
    private lateinit var rateLimiterService: RateLimiterService

    @BeforeEach
    @Suppress("UNCHECKED_CAST")
    fun setUp() {
        stringRedisTemplate = mock(StringRedisTemplate::class.java)
        valueOps = mock(ValueOperations::class.java) as ValueOperations<String, String>
        given(stringRedisTemplate.opsForValue()).willReturn(valueOps)
        rateLimiterService = RateLimiterService(stringRedisTemplate)
    }

    @Test
    fun `tryAcquire allows first request and sets TTL`() {
        val key = "ratelimit:presigned:1"
        given(valueOps.increment(key)).willReturn(1L)

        val allowed = rateLimiterService.tryAcquire(key, maxRequests = 120, window = Duration.ofMinutes(1))

        assertTrue(allowed)
        verify(stringRedisTemplate).expire(key, Duration.ofMinutes(1))
    }

    @Test
    fun `tryAcquire allows requests up to maxRequests`() {
        val key = "ratelimit:presigned:1"
        given(valueOps.increment(key)).willReturn(120L)

        val allowed = rateLimiterService.tryAcquire(key, maxRequests = 120, window = Duration.ofMinutes(1))

        assertTrue(allowed)
        verify(stringRedisTemplate, never()).expire(anyString(), any())
    }

    @Test
    fun `tryAcquire blocks requests exceeding maxRequests`() {
        val key = "ratelimit:presigned:1"
        given(valueOps.increment(key)).willReturn(121L)

        val allowed = rateLimiterService.tryAcquire(key, maxRequests = 120, window = Duration.ofMinutes(1))

        assertFalse(allowed)
    }

    @Test
    fun `tryAcquire fails open when redis throws exception`() {
        val key = "ratelimit:presigned:1"
        given(valueOps.increment(key)).willThrow(RuntimeException("Redis timeout"))

        val allowed = rateLimiterService.tryAcquire(key, maxRequests = 120, window = Duration.ofMinutes(1))

        assertTrue(allowed)
    }

    @Test
    fun `reset deletes the rate limit key`() {
        val key = "ratelimit:presigned:1"

        rateLimiterService.reset(key)

        verify(stringRedisTemplate).delete(key)
    }
}
