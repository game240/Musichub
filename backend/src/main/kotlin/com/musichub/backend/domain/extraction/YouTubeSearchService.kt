package com.musichub.backend.domain.extraction

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import com.musichub.backend.global.exception.RateLimitExceededException
import com.musichub.backend.global.ratelimit.RateLimiterService
import org.springframework.stereotype.Service
import java.time.Duration
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

@Service
class YouTubeSearchService(
    private val mediaExtractor: MediaExtractor,
    private val rateLimiterService: RateLimiterService
) {

    companion object {
        internal const val MAX_QUERY_LENGTH = 100
        internal const val DEFAULT_LIMIT = 10
        internal const val MAX_LIMIT = 10
        internal const val RATE_LIMIT_MAX_REQUESTS = 20L
        internal val RATE_LIMIT_WINDOW: Duration = Duration.ofMinutes(1)
        private const val MAX_CACHE_SIZE = 500L
        private val CACHE_TTL: Duration = Duration.ofMinutes(10)
        private const val MAX_CONCURRENT_SEARCHES = 4
        private const val SEMAPHORE_WAIT_SECONDS = 3L
    }

    private val searchCache: Cache<String, List<YouTubeSearchResultDto>> = Caffeine.newBuilder()
        .maximumSize(MAX_CACHE_SIZE)
        .expireAfterWrite(CACHE_TTL)
        .build()

    private val searchSemaphore = Semaphore(MAX_CONCURRENT_SEARCHES)

    fun search(userId: Long, rawQuery: String, limit: Int = DEFAULT_LIMIT): List<YouTubeSearchResultDto> {
        val normalizedQuery = rawQuery.trim().replace(Regex("\\s+"), " ")
        if (normalizedQuery.isEmpty()) {
            throw IllegalArgumentException("검색어를 입력해주세요.")
        }
        if (normalizedQuery.length > MAX_QUERY_LENGTH) {
            throw IllegalArgumentException("검색어는 ${MAX_QUERY_LENGTH}자 이내로 입력해주세요.")
        }

        val allowed = rateLimiterService.tryAcquire(
            key = "ratelimit:youtube-search:$userId",
            maxRequests = RATE_LIMIT_MAX_REQUESTS,
            window = RATE_LIMIT_WINDOW
        )
        if (!allowed) {
            throw RateLimitExceededException("검색 요청 횟수 제한(분당 ${RATE_LIMIT_MAX_REQUESTS}회)을 초과했습니다. 잠시 후 다시 시도해주세요.")
        }

        val boundedLimit = limit.coerceIn(1, MAX_LIMIT)
        val cacheKey = "${normalizedQuery.lowercase()}|$boundedLimit"

        searchCache.getIfPresent(cacheKey)?.let { cached ->
            return cached
        }

        val acquired = try {
            searchSemaphore.tryAcquire(SEMAPHORE_WAIT_SECONDS, TimeUnit.SECONDS)
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
            throw IllegalStateException("검색 요청이 중단되었습니다. 다시 시도해주세요.")
        }

        if (!acquired) {
            throw IllegalStateException("현재 검색 요청이 많습니다. 잠시 후 다시 시도해주세요.")
        }

        try {
            searchCache.getIfPresent(cacheKey)?.let { cached ->
                return cached
            }

            val results = mediaExtractor.searchVideos(normalizedQuery, boundedLimit)
            searchCache.put(cacheKey, results)
            return results
        } finally {
            searchSemaphore.release()
        }
    }
}
