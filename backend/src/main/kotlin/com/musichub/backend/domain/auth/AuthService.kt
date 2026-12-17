package com.musichub.backend.domain.auth

import com.musichub.backend.domain.user.AuthProvider
import com.musichub.backend.domain.user.User
import com.musichub.backend.domain.user.UserIdentity
import com.musichub.backend.domain.user.UserIdentityRepository
import com.musichub.backend.domain.user.UserRepository
import com.musichub.backend.global.mail.EmailService
import com.musichub.backend.global.security.GoogleTokenVerifierService
import com.musichub.backend.global.security.JwtProvider
import com.musichub.backend.global.security.TokenBlacklistService
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionOperations
import java.time.Duration
import java.time.Instant
import java.time.temporal.ChronoUnit

data class TokenResult(
    val accessToken: String,
    val refreshToken: String,
    val expiresIn: Long,
    val user: User
)

internal data class VerifiedGoogleUser(
    val subject: String,
    val email: String,
    val emailVerified: Boolean,
    val name: String?,
    val picture: String?
)

@Service
class AuthService(
    private val userRepository: UserRepository,
    private val userIdentityRepository: UserIdentityRepository,
    private val refreshTokenRepository: RefreshTokenRepository,
    private val jwtProvider: JwtProvider,
    private val passwordEncoder: PasswordEncoder,
    private val signupVerificationManager: SignupVerificationManager,
    private val emailService: EmailService,
    private val tokenBlacklistService: TokenBlacklistService,
    @Value("\${musichub.auth.google.client-id}") private val googleClientId: String,
    private val googleTokenVerifierService: GoogleTokenVerifierService = GoogleTokenVerifierService(googleClientId),
    private val transactionOperations: TransactionOperations = TransactionOperations.withoutTransaction()
) {
    private val log = LoggerFactory.getLogger(AuthService::class.java)

    companion object {
        val PASSWORD_REGEX = Regex("^(?=.*[A-Za-z])(?=.*\\d)(?=.*[!@#$%^&*()_+\\-=\\[\\]{};':\"\\\\|,.<>/?~]).{8,64}$")
    }

    @Transactional(readOnly = true)
    fun requestSignupVerification(email: String) {
        val normalizedEmail = email.trim().lowercase()
        ensureEmailAvailableForSignup(normalizedEmail)

        val code = signupVerificationManager.createCode(normalizedEmail)
        emailService.sendSignupVerificationCode(normalizedEmail, code)
    }

    @Transactional
    fun register(request: LocalRegisterRequest, deviceInfo: String?): TokenResult {
        require(PASSWORD_REGEX.matches(request.password)) { "비밀번호는 8자 이상이며 영문, 숫자, 특수문자를 모두 포함해야 합니다." }

        val normalizedEmail = request.email.trim().lowercase()
        ensureEmailAvailableForSignup(normalizedEmail)

        signupVerificationManager.verifyCode(normalizedEmail, request.verificationCode)

        val hashedPassword = passwordEncoder.encode(request.password)
        val defaultDisplayName = request.displayName?.trim()?.ifBlank { null }
            ?: normalizedEmail.substringBefore("@")

        val user = userRepository.save(
            User(
                authProvider = AuthProvider.LOCAL,
                providerId = normalizedEmail,
                email = normalizedEmail,
                passwordHash = hashedPassword,
                displayName = defaultDisplayName
            )
        )

        userIdentityRepository.save(
            UserIdentity(
                user = user,
                provider = AuthProvider.LOCAL,
                providerId = normalizedEmail,
                passwordHash = hashedPassword
            )
        )

        return issueTokens(user, deviceInfo)
    }

    private fun ensureEmailAvailableForSignup(normalizedEmail: String) {
        val existingIdentity = userIdentityRepository.findByProviderAndProviderId(AuthProvider.LOCAL, normalizedEmail)
        val existingLocalUser = userRepository.findByAuthProviderAndProviderId(AuthProvider.LOCAL, normalizedEmail)
        if (existingIdentity.isPresent || existingLocalUser.isPresent) {
            throw IllegalArgumentException("이미 가입된 이메일입니다.")
        }

        val existingUserByEmail = userRepository.findByEmailIgnoreCase(normalizedEmail)
        if (existingUserByEmail.isPresent) {
            throw IllegalStateException("이미 Google 계정으로 가입된 이메일입니다. Google 로그인 후 [계정 보안]에서 비밀번호를 설정해 주세요.")
        }
    }

    @Transactional
    fun loginWithLocal(request: LocalLoginRequest, deviceInfo: String?): TokenResult {
        val normalizedEmail = request.email.trim().lowercase()

        val identityOpt = userIdentityRepository.findByProviderAndProviderId(AuthProvider.LOCAL, normalizedEmail)
        if (identityOpt.isPresent) {
            val identity = identityOpt.get()
            val passwordHash = identity.passwordHash?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("이메일 또는 비밀번호가 올바르지 않습니다.")

            if (!passwordEncoder.matches(request.password, passwordHash)) {
                throw IllegalArgumentException("이메일 또는 비밀번호가 올바르지 않습니다.")
            }
            return issueTokens(identity.user, deviceInfo)
        }

        // Fallback for pre-migration users
        val user = userRepository.findByAuthProviderAndProviderId(AuthProvider.LOCAL, normalizedEmail)
            .orElseThrow { IllegalArgumentException("이메일 또는 비밀번호가 올바르지 않습니다.") }

        val passwordHash = user.passwordHash?.takeIf { it.isNotBlank() }
            ?: throw IllegalArgumentException("이메일 또는 비밀번호가 올바르지 않습니다.")

        if (!passwordEncoder.matches(request.password, passwordHash)) {
            throw IllegalArgumentException("이메일 또는 비밀번호가 올바르지 않습니다.")
        }

        userIdentityRepository.save(
            UserIdentity(
                user = user,
                provider = AuthProvider.LOCAL,
                providerId = normalizedEmail,
                passwordHash = passwordHash
            )
        )

        return issueTokens(user, deviceInfo)
    }

    internal open fun verifyGoogleIdToken(idTokenString: String): VerifiedGoogleUser {
        val idToken = googleTokenVerifierService.verify(idTokenString)

        val payload = idToken.payload
        val normalizedEmail = (payload.email ?: "").trim().lowercase()
        if (normalizedEmail.isBlank()) {
            throw IllegalArgumentException("Google 계정에 유효한 이메일 정보가 없습니다.")
        }

        return VerifiedGoogleUser(
            subject = payload.subject,
            email = normalizedEmail,
            emailVerified = payload.emailVerified == true,
            name = payload.get("name") as? String,
            picture = payload.get("picture") as? String
        )
    }

    fun loginWithGoogle(idTokenString: String, deviceInfo: String?): TokenResult {
        val googleUser = verifyGoogleIdToken(idTokenString)

        return transactionOperations.execute {
            val identityOpt = userIdentityRepository.findByProviderAndProviderId(AuthProvider.GOOGLE, googleUser.subject)
            if (identityOpt.isPresent) {
                val user = identityOpt.get().user
                updateGoogleProfile(user, googleUser)
                return@execute issueTokens(user, deviceInfo)
            }

            val existingGoogleUserOpt = userRepository.findByAuthProviderAndProviderId(AuthProvider.GOOGLE, googleUser.subject)
            if (existingGoogleUserOpt.isPresent) {
                val existingUser = existingGoogleUserOpt.get()
                updateGoogleProfile(existingUser, googleUser)
                saveGoogleIdentity(existingUser, googleUser.subject)
                return@execute issueTokens(existingUser, deviceInfo)
            }

            val existingByEmailOpt = userRepository.findByEmailIgnoreCase(googleUser.email)
            if (existingByEmailOpt.isPresent) {
                if (!googleUser.emailVerified) {
                    throw IllegalStateException("이메일 인증이 완료되지 않은 Google 계정입니다. 기존 이메일 로그인 후 [계정 보안]에서 Google 계정을 연결해 주세요.")
                }
                val existingUser = existingByEmailOpt.get()
                existingUser.email = googleUser.email
                if (existingUser.displayName.isNullOrBlank()) {
                    existingUser.displayName = googleUser.name
                }
                if (existingUser.profileImageUrl.isNullOrBlank()) {
                    existingUser.profileImageUrl = googleUser.picture
                }
                saveGoogleIdentity(existingUser, googleUser.subject)
                return@execute issueTokens(existingUser, deviceInfo)
            }

            val newUser = userRepository.save(
                User(
                    authProvider = AuthProvider.GOOGLE,
                    providerId = googleUser.subject,
                    email = googleUser.email,
                    displayName = googleUser.name,
                    profileImageUrl = googleUser.picture
                )
            )
            saveGoogleIdentity(newUser, googleUser.subject)

            issueTokens(newUser, deviceInfo)
        }!!
    }

    private fun updateGoogleProfile(user: User, googleUser: VerifiedGoogleUser) {
        // Keep initial signup email immutable; only sync Google display name / profile image
        if (user.authProvider == AuthProvider.GOOGLE) {
            user.displayName = googleUser.name ?: user.displayName
            user.profileImageUrl = googleUser.picture ?: user.profileImageUrl
        } else {
            if (user.displayName.isNullOrBlank()) {
                user.displayName = googleUser.name
            }
            if (user.profileImageUrl.isNullOrBlank()) {
                user.profileImageUrl = googleUser.picture
            }
        }
    }

    private fun saveGoogleIdentity(user: User, googleSubject: String) {
        userIdentityRepository.save(
            UserIdentity(
                user = user,
                provider = AuthProvider.GOOGLE,
                providerId = googleSubject
            )
        )
    }

    @Transactional
    fun refresh(refreshTokenValue: String, deviceInfo: String?): TokenResult {
        val tokenHash = jwtProvider.hashToken(refreshTokenValue)

        val refreshToken = refreshTokenRepository.findByTokenHash(tokenHash)
            .orElseThrow { IllegalArgumentException("존재하지 않는 리프레시 토큰입니다.") }

        if (!refreshToken.isValid) {
            // 탈취 의심 시나리오: 이미 무효화되었거나 만료된 토큰 재사용 시 해당 유저의 모든 토큰 강제 만료
            refreshTokenRepository.revokeAllByUserId(refreshToken.user.id)
            throw IllegalStateException("만료되었거나 이미 무효화된 리프레시 토큰입니다. 보안을 위해 재로그인이 필요합니다.")
        }

        // 기존 토큰 무효화 (Rotation)
        refreshToken.revoke()

        return issueTokens(refreshToken.user, deviceInfo)
    }

    @Transactional
    fun logout(refreshTokenValue: String?, accessToken: String? = null) {
        if (refreshTokenValue != null) {
            val tokenHash = jwtProvider.hashToken(refreshTokenValue)
            refreshTokenRepository.findByTokenHash(tokenHash).ifPresent {
                it.revoke()
            }
        }

        if (accessToken != null) {
            val claims = jwtProvider.parseClaims(accessToken)
            if (claims != null && claims.expiration != null) {
                val remainingMs = claims.expiration.time - System.currentTimeMillis()
                if (remainingMs > 0) {
                    tokenBlacklistService.blacklistToken(accessToken, Duration.ofMillis(remainingMs))
                }
            }
        }
    }

    private fun issueTokens(user: User, deviceInfo: String?): TokenResult {
        val accessToken = jwtProvider.generateAccessToken(user.id, user.email, user.role)
        val refreshTokenValue = jwtProvider.generateRefreshTokenValue()
        val tokenHash = jwtProvider.hashToken(refreshTokenValue)
        val expiresAt = Instant.now().plusMillis(jwtProvider.refreshTokenValidityMs)

        refreshTokenRepository.save(
            RefreshToken(
                user = user,
                tokenHash = tokenHash,
                deviceInfo = deviceInfo,
                expiresAt = expiresAt
            )
        )

        return TokenResult(
            accessToken = accessToken,
            refreshToken = refreshTokenValue,
            expiresIn = jwtProvider.accessTokenValidityMs / 1000,
            user = user
        )
    }

    @Scheduled(fixedDelay = 3_600_000L, initialDelay = 300_000L)
    fun cleanupExpiredRefreshTokens() {
        val cutoff = Instant.now().minus(1, ChronoUnit.DAYS)
        runCatching {
            val deleted = transactionOperations.execute {
                refreshTokenRepository.deleteExpiredOrRevokedBefore(cutoff, cutoff)
            } ?: 0
            if (deleted > 0) {
                log.debug("Cleaned up {} expired or revoked refresh tokens", deleted)
            }
        }.onFailure { e ->
            log.warn("Failed to clean up expired refresh tokens: {}", e.message)
        }
    }
}
