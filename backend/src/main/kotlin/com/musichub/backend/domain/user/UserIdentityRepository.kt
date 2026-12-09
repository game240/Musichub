package com.musichub.backend.domain.user

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.util.Optional

interface UserIdentityRepository : JpaRepository<UserIdentity, Long> {
    @Query("SELECT ui FROM UserIdentity ui JOIN FETCH ui.user WHERE ui.provider = :provider AND ui.providerId = :providerId")
    fun findByProviderAndProviderId(
        @Param("provider") provider: AuthProvider,
        @Param("providerId") providerId: String
    ): Optional<UserIdentity>
    fun findAllByUserId(userId: Long): List<UserIdentity>
    fun findByUserIdAndProvider(userId: Long, provider: AuthProvider): Optional<UserIdentity>
    fun countByUserId(userId: Long): Long
    fun existsByProviderAndProviderId(provider: AuthProvider, providerId: String): Boolean
}
