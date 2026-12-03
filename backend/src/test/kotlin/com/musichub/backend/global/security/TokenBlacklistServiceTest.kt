package com.musichub.backend.global.security

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock
import java.time.Duration

class TokenBlacklistServiceTest {

    private lateinit var jwtProvider: JwtProvider
    private lateinit var tokenBlacklistService: TokenBlacklistService

    @BeforeEach
    fun setUp() {
        jwtProvider = mock(JwtProvider::class.java)
        given(jwtProvider.hashToken("sample-access-token")).willReturn("hashed-token-123")
        tokenBlacklistService = TokenBlacklistService(jwtProvider)
    }

    @Test
    fun `blacklistToken stores token hash and isBlacklisted returns true within TTL`() {
        val token = "sample-access-token"

        tokenBlacklistService.blacklistToken(token, Duration.ofMinutes(10))

        assertTrue(tokenBlacklistService.isBlacklisted(token))
    }

    @Test
    fun `blacklistToken ignores negative or zero TTL`() {
        val token = "sample-access-token"

        tokenBlacklistService.blacklistToken(token, Duration.ZERO)
        tokenBlacklistService.blacklistToken(token, Duration.ofSeconds(-5))

        assertFalse(tokenBlacklistService.isBlacklisted(token))
    }

    @Test
    fun `isBlacklisted returns false after TTL expires`() {
        val token = "sample-access-token"

        tokenBlacklistService.blacklistToken(token, Duration.ofMillis(25))
        assertTrue(tokenBlacklistService.isBlacklisted(token))

        Thread.sleep(60)
        assertFalse(tokenBlacklistService.isBlacklisted(token))
    }

    @Test
    fun `isBlacklisted returns false when token is blank or not blacklisted`() {
        assertFalse(tokenBlacklistService.isBlacklisted(null))
        assertFalse(tokenBlacklistService.isBlacklisted(" "))
        assertFalse(tokenBlacklistService.isBlacklisted("sample-access-token"))
    }
}
