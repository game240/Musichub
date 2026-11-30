package com.musichub.backend.domain.auth

import com.fasterxml.jackson.annotation.JsonIgnoreProperties

@JsonIgnoreProperties(ignoreUnknown = true)
data class RefreshTokenData(
    val userId: Long,
    val deviceInfo: String? = null,
    val createdAt: Long = System.currentTimeMillis()
)
