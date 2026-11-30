package com.musichub.backend.domain.storage

import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.stereotype.Service
import software.amazon.awssdk.core.sync.RequestBody
import software.amazon.awssdk.services.s3.S3Client
import software.amazon.awssdk.services.s3.model.*
import software.amazon.awssdk.services.s3.presigner.S3Presigner
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest
import software.amazon.awssdk.services.s3.presigner.model.PutObjectPresignRequest
import java.io.InputStream
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.time.Duration

@Service
class CloudflareR2StorageService(
    @Value("\${musichub.storage.r2.bucket}") private val bucketName: String,
    private val s3Client: S3Client,
    private val s3Presigner: S3Presigner,
    private val stringRedisTemplate: StringRedisTemplate
) : StorageService {

    private val log = LoggerFactory.getLogger(CloudflareR2StorageService::class.java)

    companion object {
        private const val PRESIGNED_CACHE_PREFIX = "presigned:get:"
        private val DEFAULT_CACHE_TTL = Duration.ofMinutes(50)
    }

    private fun cacheKey(key: String): String = "$PRESIGNED_CACHE_PREFIX$key"

    override fun generatePresignedGetUrl(key: String, duration: Duration): String {
        val cacheKey = cacheKey(key)

        // 1. Redis 캐시 확인 (인메모리 초고속 반환)
        try {
            val cachedUrl = stringRedisTemplate.opsForValue().get(cacheKey)
            if (cachedUrl != null) {
                return cachedUrl
            }
        } catch (e: Exception) {
            log.error("Failed to read presigned GET URL from Redis cache for key: $key", e)
        }

        // 2. S3 Presigner로 서명 URL 생성
        val getRequest = GetObjectRequest.builder()
            .bucket(bucketName)
            .key(key)
            .build()

        val presignRequest = GetObjectPresignRequest.builder()
            .signatureDuration(duration)
            .getObjectRequest(getRequest)
            .build()

        val presignedUrl = s3Presigner.presignGetObject(presignRequest).url().toString()

        // 3. Redis에 캐싱 (1시간 이상이면 50분 TTL, 그보다 작으면 duration에 비례한 안전 TTL)
        try {
            val cacheTtl = if (duration >= Duration.ofHours(1)) {
                DEFAULT_CACHE_TTL
            } else if (duration > Duration.ofMinutes(10)) {
                duration.minusMinutes(5)
            } else {
                duration
            }
            stringRedisTemplate.opsForValue().set(cacheKey, presignedUrl, cacheTtl)
        } catch (e: Exception) {
            log.error("Failed to cache presigned GET URL to Redis for key: $key", e)
        }

        return presignedUrl
    }

    override fun generatePresignedDownloadUrl(
        key: String,
        downloadFilename: String,
        duration: Duration
    ): String {
        val asciiFallback = downloadFilename.replace(Regex("[^a-zA-Z0-9._-]"), "_")
        val encodedUtf8 = URLEncoder.encode(downloadFilename, StandardCharsets.UTF_8.toString())
            .replace("+", "%20")
        val contentDisposition = "attachment; filename=\"$asciiFallback\"; filename*=UTF-8''$encodedUtf8"

        val getRequest = GetObjectRequest.builder()
            .bucket(bucketName)
            .key(key)
            .responseContentDisposition(contentDisposition)
            .build()

        val presignRequest = GetObjectPresignRequest.builder()
            .signatureDuration(duration)
            .getObjectRequest(getRequest)
            .build()

        return s3Presigner.presignGetObject(presignRequest).url().toString()
    }

    override fun generatePresignedPutUrl(key: String, mimeType: String, duration: Duration): String {
        val putRequest = PutObjectRequest.builder()
            .bucket(bucketName)
            .key(key)
            .contentType(mimeType)
            .build()

        val presignRequest = PutObjectPresignRequest.builder()
            .signatureDuration(duration)
            .putObjectRequest(putRequest)
            .build()

        return s3Presigner.presignPutObject(presignRequest).url().toString()
    }

    override fun upload(key: String, inputStream: InputStream, contentLength: Long, mimeType: String) {
        val putRequest = PutObjectRequest.builder()
            .bucket(bucketName)
            .key(key)
            .contentType(mimeType)
            .contentLength(contentLength)
            .build()

        s3Client.putObject(putRequest, RequestBody.fromInputStream(inputStream, contentLength))
    }

    override fun getObject(key: String): InputStream {
        val getRequest = GetObjectRequest.builder()
            .bucket(bucketName)
            .key(key)
            .build()

        return s3Client.getObject(getRequest)
    }

    override fun getMetadata(key: String): StorageObjectMetadata {
        val headRequest = HeadObjectRequest.builder()
            .bucket(bucketName)
            .key(key)
            .build()

        val response = s3Client.headObject(headRequest)
        return StorageObjectMetadata(
            key = key,
            contentLength = response.contentLength(),
            contentType = response.contentType()
        )
    }

    override fun delete(key: String) {
        val deleteRequest = DeleteObjectRequest.builder()
            .bucket(bucketName)
            .key(key)
            .build()

        s3Client.deleteObject(deleteRequest)

        // 캐시 무효화 (Eviction)
        try {
            stringRedisTemplate.delete(cacheKey(key))
        } catch (e: Exception) {
            log.error("Failed to delete cached presigned URL for key: $key", e)
        }
    }
}
