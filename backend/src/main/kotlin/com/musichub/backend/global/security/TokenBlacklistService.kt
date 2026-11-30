package com.musichub.backend.global.security

import org.slf4j.LoggerFactory
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.stereotype.Service
import java.time.Duration

@Service
class TokenBlacklistService(
    private val stringRedisTemplate: StringRedisTemplate,
    private val jwtProvider: JwtProvider
) {
    private val log = LoggerFactory.getLogger(TokenBlacklistService::class.java)

    companion object {
        private const val BLACKLIST_PREFIX = "auth:blacklist:"
    }

    fun blacklistToken(accessToken: String?, ttl: Duration?) {
        if (accessToken.isNullOrBlank() || ttl == null || ttl.isNegative || ttl.isZero) return
        val tokenHash = jwtProvider.hashToken(accessToken)
        try {
            stringRedisTemplate.opsForValue().set("$BLACKLIST_PREFIX$tokenHash", "revoked", ttl)
        } catch (e: Exception) {
            log.error("Failed to blacklist access token in Redis", e)
        }
    }

    fun isBlacklisted(accessToken: String?): Boolean {
        if (accessToken.isNullOrBlank()) return false
        val tokenHash = jwtProvider.hashToken(accessToken)
        return try {
            stringRedisTemplate.hasKey("$BLACKLIST_PREFIX$tokenHash") == true
        } catch (e: Exception) {
            log.error("Failed to check token blacklist in Redis", e)
            false
        }
    }
}
