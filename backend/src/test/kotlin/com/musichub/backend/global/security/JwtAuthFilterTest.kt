package com.musichub.backend.global.security

import com.musichub.backend.domain.user.UserRole
import io.jsonwebtoken.Claims
import jakarta.servlet.FilterChain
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.BDDMockito.given
import org.mockito.Mockito.*
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.security.core.context.SecurityContextHolder

class JwtAuthFilterTest {

    private lateinit var jwtProvider: JwtProvider
    private lateinit var tokenBlacklistService: TokenBlacklistService
    private lateinit var filterChain: FilterChain
    private lateinit var jwtAuthFilter: JwtAuthFilter

    @BeforeEach
    fun setUp() {
        jwtProvider = mock(JwtProvider::class.java)
        tokenBlacklistService = mock(TokenBlacklistService::class.java)
        filterChain = mock(FilterChain::class.java)
        jwtAuthFilter = JwtAuthFilter(jwtProvider, tokenBlacklistService)
        SecurityContextHolder.clearContext()
    }

    @AfterEach
    fun tearDown() {
        SecurityContextHolder.clearContext()
    }

    @Test
    fun `doFilterInternal sets authentication when token is valid and not blacklisted`() {
        val request = MockHttpServletRequest()
        request.addHeader("Authorization", "Bearer valid-token")
        val response = MockHttpServletResponse()

        given(tokenBlacklistService.isBlacklisted("valid-token")).willReturn(false)

        val claims = mock(Claims::class.java)
        given(claims.subject).willReturn("1")
        given(claims.get("email", String::class.java)).willReturn("test@example.com")
        given(claims.get("role", String::class.java)).willReturn("ADMIN")
        given(jwtProvider.parseClaims("valid-token")).willReturn(claims)

        jwtAuthFilter.doFilter(request, response, filterChain)

        assertNotNull(SecurityContextHolder.getContext().authentication)
        val principal = SecurityContextHolder.getContext().authentication.principal as UserPrincipal
        assertEquals(1L, principal.id)
        assertEquals("test@example.com", principal.email)
        assertEquals(UserRole.ADMIN, principal.role)
        verify(filterChain).doFilter(request, response)
    }

    @Test
    fun `doFilterInternal skips authentication when token is blacklisted`() {
        val request = MockHttpServletRequest()
        request.addHeader("Authorization", "Bearer blacklisted-token")
        val response = MockHttpServletResponse()

        given(tokenBlacklistService.isBlacklisted("blacklisted-token")).willReturn(true)

        jwtAuthFilter.doFilter(request, response, filterChain)

        assertNull(SecurityContextHolder.getContext().authentication)
        verify(filterChain).doFilter(request, response)
        verify(jwtProvider, never()).parseClaims(anyString())
    }

    @Test
    fun `doFilterInternal proceeds without authentication when no Authorization header`() {
        val request = MockHttpServletRequest()
        val response = MockHttpServletResponse()

        jwtAuthFilter.doFilter(request, response, filterChain)

        assertNull(SecurityContextHolder.getContext().authentication)
        verify(filterChain).doFilter(request, response)
    }
}
