package com.musichub.backend.global.exception

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus

class GlobalExceptionHandlerTest {

    private val exceptionHandler = GlobalExceptionHandler()

    @Test
    fun `handleDataIntegrityViolation returns 409 Conflict with clean message`() {
        val ex = DataIntegrityViolationException("duplicate key value violates unique constraint uq_users_email")

        val response = exceptionHandler.handleDataIntegrityViolation(ex)

        assertEquals(HttpStatus.CONFLICT, response.statusCode)
        assertEquals(409, response.body?.status)
        assertEquals("Conflict", response.body?.error)
        assertEquals("이미 사용 중인 정보이거나 중복된 요청입니다.", response.body?.message)
    }
}
