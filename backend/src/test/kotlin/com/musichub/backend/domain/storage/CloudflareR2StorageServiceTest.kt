package com.musichub.backend.domain.storage

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.ArgumentCaptor
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.eq
import org.mockito.BDDMockito.given
import org.mockito.Mockito.*
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.data.redis.core.ValueOperations
import software.amazon.awssdk.services.s3.S3Client
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest
import software.amazon.awssdk.services.s3.model.DeleteObjectResponse
import software.amazon.awssdk.services.s3.presigner.S3Presigner
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest
import software.amazon.awssdk.services.s3.presigner.model.PresignedGetObjectRequest
import java.net.URI
import java.time.Duration

class CloudflareR2StorageServiceTest {

    private lateinit var s3Client: S3Client
    private lateinit var s3Presigner: S3Presigner
    private lateinit var stringRedisTemplate: StringRedisTemplate
    @Suppress("UNCHECKED_CAST")
    private lateinit var valueOps: ValueOperations<String, String>

    private lateinit var storageService: CloudflareR2StorageService

    @BeforeEach
    @Suppress("UNCHECKED_CAST")
    fun setUp() {
        s3Client = mock(S3Client::class.java)
        s3Presigner = mock(S3Presigner::class.java)
        stringRedisTemplate = mock(StringRedisTemplate::class.java)
        valueOps = mock(ValueOperations::class.java) as ValueOperations<String, String>
        given(stringRedisTemplate.opsForValue()).willReturn(valueOps)

        storageService = CloudflareR2StorageService(
            bucketName = "test-bucket",
            s3Client = s3Client,
            s3Presigner = s3Presigner,
            stringRedisTemplate = stringRedisTemplate
        )
    }

    @Test
    fun `generatePresignedGetUrl returns cached URL directly from Redis when present`() {
        val storageKey = "users/1/audio/track1.mp3"
        val cachedUrl = "https://r2.test.com/cached-signed-url"
        given(valueOps.get("presigned:get:$storageKey")).willReturn(cachedUrl)

        val result = storageService.generatePresignedGetUrl(storageKey)

        assertEquals(cachedUrl, result)
        // Verify S3Presigner was NOT called since Redis hit
        verifyNoInteractions(s3Presigner)
    }

    @Test
    fun `generatePresignedGetUrl generates URL via S3Presigner and caches to Redis when cache miss`() {
        val storageKey = "users/1/audio/track1.mp3"
        val generatedUrl = "https://r2.test.com/freshly-generated-url"
        given(valueOps.get("presigned:get:$storageKey")).willReturn(null)

        val presignedGetObjectRequest = mock(PresignedGetObjectRequest::class.java)
        given(presignedGetObjectRequest.url()).willReturn(URI.create(generatedUrl).toURL())
        given(s3Presigner.presignGetObject(any(GetObjectPresignRequest::class.java))).willReturn(presignedGetObjectRequest)

        val result = storageService.generatePresignedGetUrl(storageKey, Duration.ofHours(1))

        assertEquals(generatedUrl, result)

        // Verify S3Presigner was called
        verify(s3Presigner).presignGetObject(any(GetObjectPresignRequest::class.java))

        // Verify Redis was updated with 50-minute TTL
        verify(valueOps).set(eq("presigned:get:$storageKey"), eq(generatedUrl), eq(Duration.ofMinutes(50)))
    }

    @Test
    fun `delete deletes object from S3 and evicts presigned URL from Redis cache`() {
        val storageKey = "users/1/audio/track1.mp3"
        given(s3Client.deleteObject(any(DeleteObjectRequest::class.java))).willReturn(DeleteObjectResponse.builder().build())

        storageService.delete(storageKey)

        val captor = ArgumentCaptor.forClass(DeleteObjectRequest::class.java)
        verify(s3Client).deleteObject(captor.capture())
        assertEquals("test-bucket", captor.value.bucket())
        assertEquals(storageKey, captor.value.key())

        // Verify Redis cache key is deleted
        verify(stringRedisTemplate).delete("presigned:get:$storageKey")
    }
}
