package com.musichub.backend.global.config

import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Test
import org.mockito.Mockito.mock
import org.springframework.data.redis.connection.RedisConnectionFactory

class RedisConfigTest {

    private val redisConfig = RedisConfig()
    private val connectionFactory = mock(RedisConnectionFactory::class.java)
    private val objectMapper: ObjectMapper = jacksonObjectMapper()

    @Test
    fun `redisTemplate bean is created with serializers`() {
        val template = redisConfig.redisTemplate(connectionFactory, objectMapper)
        assertNotNull(template)
        assertNotNull(template.keySerializer)
        assertNotNull(template.valueSerializer)
        assertNotNull(template.hashKeySerializer)
        assertNotNull(template.hashValueSerializer)
    }

    @Test
    fun `stringRedisTemplate bean is created`() {
        val stringTemplate = redisConfig.stringRedisTemplate(connectionFactory)
        assertNotNull(stringTemplate)
        assertNotNull(stringTemplate.keySerializer)
        assertNotNull(stringTemplate.valueSerializer)
    }
}
