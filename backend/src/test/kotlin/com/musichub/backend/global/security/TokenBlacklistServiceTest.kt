package com.musichub.backend.global.security

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.BDDMockito.given
import org.mockito.Mockito.*
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.data.redis.core.ValueOperations
import java.time.Duration

class TokenBlacklistServiceTest {

    private lateinit var stringRedisTemplate: StringRedisTemplate
    @Suppress("UNCHECKED_CAST")
    private lateinit var valueOps: ValueOperations<String, String>
    private lateinit var jwtProvider: JwtProvider
    private lateinit var tokenBlacklistService: TokenBlacklistService

    @BeforeEach
    @Suppress("UNCHECKED_CAST")
    fun setUp() {
        stringRedisTemplate = mock(StringRedisTemplate::class.java)
        valueOps = mock(ValueOperations::class.java) as ValueOperations<String, String>
        given(stringRedisTemplate.opsForValue()).willReturn(valueOps)
        jwtProvider = mock(JwtProvider::class.java)

        given(jwtProvider.hashToken("sample-access-token")).willReturn("hashed-token-123")

        tokenBlacklistService = TokenBlacklistService(stringRedisTemplate, jwtProvider)
    }

    @Test
    fun `blacklistToken stores token hash to redis with remaining TTL`() {
        val token = "sample-access-token"
        val ttl = Duration.ofMinutes(10)

        tokenBlacklistService.blacklistToken(token, ttl)

        verify(valueOps).set("auth:blacklist:hashed-token-123", "revoked", ttl)
    }

    @Test
    fun `blacklistToken ignores negative or zero TTL`() {
        val token = "sample-access-token"

        tokenBlacklistService.blacklistToken(token, Duration.ZERO)
        tokenBlacklistService.blacklistToken(token, Duration.ofSeconds(-5))

        verifyNoInteractions(valueOps)
    }

    @Test
    fun `isBlacklisted returns true when token key exists in redis`() {
        given(stringRedisTemplate.hasKey("auth:blacklist:hashed-token-123")).willReturn(true)

        val result = tokenBlacklistService.isBlacklisted("sample-access-token")

        assertTrue(result)
    }

    @Test
    fun `isBlacklisted returns false when token key does not exist in redis`() {
        given(stringRedisTemplate.hasKey("auth:blacklist:hashed-token-123")).willReturn(false)

        val result = tokenBlacklistService.isBlacklisted("sample-access-token")

        assertFalse(result)
    }

    @Test
    fun `isBlacklisted fails open and returns false when redis throws exception`() {
        given(stringRedisTemplate.hasKey("auth:blacklist:hashed-token-123")).willThrow(RuntimeException("Redis error"))

        val result = tokenBlacklistService.isBlacklisted("sample-access-token")

        assertFalse(result)
    }
}
