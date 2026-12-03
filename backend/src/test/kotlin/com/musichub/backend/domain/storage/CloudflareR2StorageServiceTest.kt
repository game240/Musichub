package com.musichub.backend.domain.storage

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.ArgumentCaptor
import org.mockito.ArgumentMatchers.any
import org.mockito.BDDMockito.given
import org.mockito.Mockito.*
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

    private lateinit var storageService: CloudflareR2StorageService

    @BeforeEach
    fun setUp() {
        s3Client = mock(S3Client::class.java)
        s3Presigner = mock(S3Presigner::class.java)

        storageService = CloudflareR2StorageService(
            bucketName = "test-bucket",
            s3Client = s3Client,
            s3Presigner = s3Presigner
        )
    }

    @Test
    fun `generatePresignedGetUrl returns cached URL on second call without calling S3Presigner again`() {
        val storageKey = "users/1/audio/track1.mp3"
        val generatedUrl = "https://r2.test.com/freshly-generated-url"

        val presignedGetObjectRequest = mock(PresignedGetObjectRequest::class.java)
        given(presignedGetObjectRequest.url()).willReturn(URI.create(generatedUrl).toURL())
        given(s3Presigner.presignGetObject(any(GetObjectPresignRequest::class.java))).willReturn(presignedGetObjectRequest)

        val first = storageService.generatePresignedGetUrl(storageKey, Duration.ofHours(1))
        val second = storageService.generatePresignedGetUrl(storageKey, Duration.ofHours(1))

        assertEquals(generatedUrl, first)
        assertEquals(generatedUrl, second)
        verify(s3Presigner, times(1)).presignGetObject(any(GetObjectPresignRequest::class.java))
    }

    @Test
    fun `delete deletes object from S3 and evicts presigned URL from Caffeine cache`() {
        val storageKey = "users/1/audio/track1.mp3"
        val url1 = "https://r2.test.com/url-1"
        val url2 = "https://r2.test.com/url-2"

        val req1 = mock(PresignedGetObjectRequest::class.java)
        given(req1.url()).willReturn(URI.create(url1).toURL())
        val req2 = mock(PresignedGetObjectRequest::class.java)
        given(req2.url()).willReturn(URI.create(url2).toURL())
        given(s3Presigner.presignGetObject(any(GetObjectPresignRequest::class.java)))
            .willReturn(req1)
            .willReturn(req2)
        given(s3Client.deleteObject(any(DeleteObjectRequest::class.java)))
            .willReturn(DeleteObjectResponse.builder().build())

        assertEquals(url1, storageService.generatePresignedGetUrl(storageKey, Duration.ofHours(1)))

        storageService.delete(storageKey)

        val captor = ArgumentCaptor.forClass(DeleteObjectRequest::class.java)
        verify(s3Client).deleteObject(captor.capture())
        assertEquals("test-bucket", captor.value.bucket())
        assertEquals(storageKey, captor.value.key())

        // After eviction, next call must re-sign via S3Presigner
        assertEquals(url2, storageService.generatePresignedGetUrl(storageKey, Duration.ofHours(1)))
        verify(s3Presigner, times(2)).presignGetObject(any(GetObjectPresignRequest::class.java))
    }
}
