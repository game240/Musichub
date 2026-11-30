package com.musichub.backend.global.exception

class RateLimitExceededException(
    message: String = "요청 횟수 제한을 초과했습니다. 잠시 후 다시 시도해 주세요.",
    val retryAfterSeconds: Long = 60
) : RuntimeException(message)
