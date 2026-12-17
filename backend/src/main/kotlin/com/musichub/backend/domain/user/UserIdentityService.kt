package com.musichub.backend.domain.user

import com.musichub.backend.global.mail.EmailService
import com.musichub.backend.global.security.GoogleTokenVerifierService
import org.springframework.beans.factory.annotation.Value
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionOperations
import java.time.Instant

data class IdentityDto(
    val provider: AuthProvider,
    val identifier: String,
    val createdAt: Instant
)

data class UserIdentitiesDto(
    val hasPassword: Boolean,
    val identities: List<IdentityDto>
)

@Service
class UserIdentityService(
    private val userRepository: UserRepository,
    private val userIdentityRepository: UserIdentityRepository,
    private val passwordEncoder: PasswordEncoder,
    private val verificationManager: PasswordSetupVerificationManager,
    private val emailService: EmailService,
    @Value("\${musichub.auth.google.client-id}") private val googleClientId: String,
    private val googleTokenVerifierService: GoogleTokenVerifierService = GoogleTokenVerifierService(googleClientId),
    private val transactionOperations: TransactionOperations = TransactionOperations.withoutTransaction()
) {
    companion object {
        val PASSWORD_REGEX = Regex("^(?=.*[A-Za-z])(?=.*\\d)(?=.*[!@#$%^&*()_+\\-=\\[\\]{};':\"\\\\|,.<>/?~]).{8,64}$")
    }

    @Transactional(readOnly = true)
    fun getIdentities(userId: Long): UserIdentitiesDto {
        val user = userRepository.findById(userId)
            .orElseThrow { NoSuchElementException("사용자를 찾을 수 없습니다.") }

        val identities = userIdentityRepository.findAllByUserId(userId)
        val hasPassword = identities.any { it.provider == AuthProvider.LOCAL && !it.passwordHash.isNullOrBlank() }
            || !user.passwordHash.isNullOrBlank()

        val dtos = identities.map { identity ->
            IdentityDto(
                provider = identity.provider,
                identifier = if (identity.provider == AuthProvider.LOCAL) identity.providerId else user.email,
                createdAt = identity.createdAt
            )
        }

        return UserIdentitiesDto(
            hasPassword = hasPassword,
            identities = dtos
        )
    }

    @Transactional
    fun requestPasswordVerification(userId: Long) {
        val user = userRepository.findById(userId)
            .orElseThrow { NoSuchElementException("사용자를 찾을 수 없습니다.") }

        val hasPassword = userIdentityRepository.findByUserIdAndProvider(userId, AuthProvider.LOCAL)
            .map { !it.passwordHash.isNullOrBlank() }
            .orElse(false) || !user.passwordHash.isNullOrBlank()

        val code = verificationManager.createCode(userId)
        if (hasPassword) {
            emailService.sendPasswordChangeCode(user.email, code)
        } else {
            emailService.sendPasswordSetupCode(user.email, code)
        }
    }

    @Transactional
    fun requestPasswordSetup(userId: Long) {
        requestPasswordVerification(userId)
    }

    @Transactional
    fun confirmPasswordSetup(userId: Long, code: String, newPassword: String) {
        setPassword(userId, code, null, newPassword)
    }

    @Transactional
    fun setPassword(userId: Long, code: String, currentPassword: String?, newPassword: String) {
        require(PASSWORD_REGEX.matches(newPassword)) { "비밀번호는 8자 이상이며 영문, 숫자, 특수문자를 모두 포함해야 합니다." }

        verificationManager.verifyCode(userId, code)

        val user = userRepository.findById(userId)
            .orElseThrow { NoSuchElementException("사용자를 찾을 수 없습니다.") }

        val localIdentityOpt = userIdentityRepository.findByUserIdAndProvider(userId, AuthProvider.LOCAL)
        val hasPassword = localIdentityOpt.map { !it.passwordHash.isNullOrBlank() }.orElse(false)
            || !user.passwordHash.isNullOrBlank()

        if (hasPassword) {
            val identity = localIdentityOpt.orElse(null)
            val currentHash = identity?.passwordHash ?: user.passwordHash
            if (currentPassword.isNullOrBlank()) {
                throw IllegalArgumentException("기존 비밀번호를 입력해 주세요.")
            }
            if (currentHash.isNullOrBlank() || !passwordEncoder.matches(currentPassword, currentHash)) {
                throw IllegalArgumentException("현재 비밀번호가 일치하지 않습니다.")
            }
        }

        val hashed = passwordEncoder.encode(newPassword)
        if (localIdentityOpt.isPresent) {
            val identity = localIdentityOpt.get()
            identity.passwordHash = hashed
        } else {
            // Google 등으로 최초 가입한 후 일반 로그인(비밀번호) 수단 신규 추가
            userIdentityRepository.save(
                UserIdentity(
                    user = user,
                    provider = AuthProvider.LOCAL,
                    providerId = user.email.trim().lowercase(),
                    passwordHash = hashed
                )
            )
        }
        user.passwordHash = hashed
    }

    fun linkGoogle(userId: Long, idTokenString: String) {
        val idToken = googleTokenVerifierService.verify(idTokenString)

        val payload = idToken.payload
        val googleSubject = payload.subject

        transactionOperations.executeWithoutResult {
            val existingIdentity = userIdentityRepository.findByProviderAndProviderId(AuthProvider.GOOGLE, googleSubject)
            if (existingIdentity.isPresent) {
                if (existingIdentity.get().user.id != userId) {
                    throw IllegalStateException("해당 Google 계정은 이미 다른 담음 계정에 연결되어 있습니다.")
                }
                return@executeWithoutResult
            }

            val user = userRepository.findById(userId)
                .orElseThrow { NoSuchElementException("사용자를 찾을 수 없습니다.") }

            userIdentityRepository.save(
                UserIdentity(
                    user = user,
                    provider = AuthProvider.GOOGLE,
                    providerId = googleSubject
                )
            )
        }
    }

    @Transactional
    fun unlinkProvider(userId: Long, provider: AuthProvider) {
        val count = userIdentityRepository.countByUserId(userId)
        if (count <= 1) {
            throw IllegalStateException("최소 하나 이상의 로그인 수단이 유지되어야 합니다.")
        }

        val identity = userIdentityRepository.findByUserIdAndProvider(userId, provider)
            .orElseThrow { IllegalArgumentException("연결되어 있지 않은 로그인 수단입니다.") }

        userIdentityRepository.delete(identity)

        if (provider == AuthProvider.LOCAL) {
            userRepository.findById(userId).ifPresent {
                it.passwordHash = null
            }
        }
    }
}
