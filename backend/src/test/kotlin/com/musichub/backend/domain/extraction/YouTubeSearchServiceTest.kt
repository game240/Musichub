package com.musichub.backend.domain.extraction

import com.musichub.backend.global.exception.RateLimitExceededException
import com.musichub.backend.global.ratelimit.RateLimiterService
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.DisplayName
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock
import org.mockito.Mockito.times
import org.mockito.Mockito.verify

class YouTubeSearchServiceTest {

    private lateinit var mediaExtractor: MediaExtractor
    private lateinit var rateLimiterService: RateLimiterService
    private lateinit var youTubeSearchService: YouTubeSearchService

    @BeforeEach
    fun setUp() {
        mediaExtractor = mock(MediaExtractor::class.java)
        rateLimiterService = RateLimiterService()
        youTubeSearchService = YouTubeSearchService(mediaExtractor, rateLimiterService)
    }

    @Test
    @DisplayName("빈 검색어나 100자 초과 검색어 입력 시 IllegalArgumentException 발생")
    fun `search rejects blank or overly long queries`() {
        assertThrows<IllegalArgumentException> {
            youTubeSearchService.search(1L, "   ")
        }
        assertThrows<IllegalArgumentException> {
            youTubeSearchService.search(1L, "a".repeat(101))
        }
    }

    @Test
    @DisplayName("검색어를 정규화하고 limit을 1..10 범위로 제한하며 동일 검색어는 캐시에서 반환한다")
    fun `search normalizes query clamps limit and caches results`() {
        val sampleResults = listOf(
            YouTubeSearchResultDto(
                videoId = "abc123",
                title = "Sample Track",
                channel = "Artist",
                durationSeconds = 200L,
                thumbnailUrl = "https://i.ytimg.com/vi/abc123/hqdefault.jpg",
                url = "https://www.youtube.com/watch?v=abc123"
            )
        )
        given(mediaExtractor.searchVideos("IU Palette", 10)).willReturn(sampleResults)

        val first = youTubeSearchService.search(1L, "  IU   Palette ", 50)
        val second = youTubeSearchService.search(2L, "iu palette", 10)

        assertEquals(sampleResults, first)
        assertEquals(sampleResults, second)
        verify(mediaExtractor, times(1)).searchVideos("IU Palette", 10)
    }

    @Test
    @DisplayName("사용자별 분당 검색 횟수 제한 초과 시 RateLimitExceededException 발생")
    fun `search throws RateLimitExceededException when rate limit exceeded`() {
        given(mediaExtractor.searchVideos("cached song", 10)).willReturn(emptyList())

        repeat(YouTubeSearchService.RATE_LIMIT_MAX_REQUESTS.toInt()) {
            youTubeSearchService.search(7L, "cached song", 10)
        }

        assertThrows<RateLimitExceededException> {
            youTubeSearchService.search(7L, "cached song", 10)
        }
    }
}
