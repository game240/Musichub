package com.musichub.backend.domain.storage

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import com.github.benmanes.caffeine.cache.Expiry
import org.springframework.beans.factory.annotation.Value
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
    private val s3Presigner: S3Presigner
) : StorageService {

    private data class CachedPresignedUrl(
        val url: String,
        val ttlNanos: Long,
        val expiresAtNanos: Long
    )

    companion object {
        private val DEFAULT_CACHE_TTL = Duration.ofMinutes(50)
        private const val MAX_PRESIGNED_CACHE_SIZE = 10_000L
    }

    private val presignedCache: Cache<String, CachedPresignedUrl> = Caffeine.newBuilder()
        .maximumSize(MAX_PRESIGNED_CACHE_SIZE)
        .expireAfter(object : Expiry<String, CachedPresignedUrl> {
            override fun expireAfterCreate(key: String, value: CachedPresignedUrl, currentTime: Long): Long =
                value.ttlNanos

            override fun expireAfterUpdate(
                key: String,
                value: CachedPresignedUrl,
                currentTime: Long,
                currentDuration: Long
            ): Long = value.ttlNanos

            override fun expireAfterRead(
                key: String,
                value: CachedPresignedUrl,
                currentTime: Long,
                currentDuration: Long
            ): Long = currentDuration
        })
        .build()

    override fun generatePresignedGetUrl(key: String, duration: Duration): String {
        return generatePresignedGetUrlWithExpiry(key, duration).url
    }

    override fun generatePresignedGetUrlWithExpiry(key: String, duration: Duration): PresignedGetUrl {
        val nowNanos = System.nanoTime()

        // 1. Caffeine 로컬 캐시 확인 (실제 잔여 만료 시간 계산)
        presignedCache.getIfPresent(key)?.let { cached ->
            val remainingNanos = cached.expiresAtNanos - nowNanos
            if (remainingNanos > 0L) {
                return PresignedGetUrl(
                    url = cached.url,
                    expiresInSeconds = remainingNanos / 1_000_000_000L
                )
            }
            presignedCache.invalidate(key)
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
        val expiresAtNanos = nowNanos + duration.toNanos()

        // 3. Caffeine에 캐싱 (1시간 이상이면 50분 TTL, 그보다 작으면 duration에 비례한 안전 TTL)
        val cacheTtl = if (duration >= Duration.ofHours(1)) {
            DEFAULT_CACHE_TTL
        } else if (duration > Duration.ofMinutes(10)) {
            duration.minusMinutes(5)
        } else {
            duration
        }
        if (!cacheTtl.isNegative && !cacheTtl.isZero) {
            presignedCache.put(key, CachedPresignedUrl(presignedUrl, cacheTtl.toNanos(), expiresAtNanos))
        }

        return PresignedGetUrl(
            url = presignedUrl,
            expiresInSeconds = duration.seconds.coerceAtLeast(0L)
        )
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

    override fun copyObject(sourceKey: String, destinationKey: String) {
        val copyRequest = CopyObjectRequest.builder()
            .sourceBucket(bucketName)
            .sourceKey(sourceKey)
            .destinationBucket(bucketName)
            .destinationKey(destinationKey)
            .build()

        s3Client.copyObject(copyRequest)
    }

    override fun exists(key: String): Boolean {
        val headRequest = HeadObjectRequest.builder()
            .bucket(bucketName)
            .key(key)
            .build()

        return try {
            s3Client.headObject(headRequest)
            true
        } catch (_: NoSuchKeyException) {
            false
        } catch (e: S3Exception) {
            if (e.statusCode() == 404) {
                false
            } else {
                throw e
            }
        }
    }

    override fun delete(key: String) {
        val deleteRequest = DeleteObjectRequest.builder()
            .bucket(bucketName)
            .key(key)
            .build()

        s3Client.deleteObject(deleteRequest)

        // 캐시 무효화 (Eviction)
        presignedCache.invalidate(key)
    }
}
