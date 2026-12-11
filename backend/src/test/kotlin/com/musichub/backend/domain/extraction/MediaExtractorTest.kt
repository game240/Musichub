package com.musichub.backend.domain.extraction

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.DisplayName
import org.junit.jupiter.api.Test

class MediaExtractorTest {

    private val mediaExtractor = MediaExtractor()

    @Test
    @DisplayName("MUSICHUB_TITLE 접두어가 붙은 제목 라인은 대괄호로 시작하는 제목도 정확히 추출한다")
    fun `processStdoutLine extracts prefixed title including bracketed titles`() {
        val title = mediaExtractor.processStdoutLine("MUSICHUB_TITLE:[MV] Test Artist - Song", null)
        assertEquals("[MV] Test Artist - Song", title)
    }

    @Test
    @DisplayName("yt-dlp download 진행률 라인을 파싱해 콜백으로 전달한다")
    fun `processStdoutLine parses download percentage lines`() {
        val reportedPercents = mutableListOf<Double>()
        val listener = object : ExtractionProgressListener {
            override fun onDownloadProgress(percent: Double) {
                reportedPercents.add(percent)
            }
        }

        assertNull(mediaExtractor.processStdoutLine("[youtube] abc123: Downloading webpage", listener))
        assertNull(mediaExtractor.processStdoutLine("[download]   0.0% of ~  4.50MiB at  100.00KiB/s ETA 00:45", listener))
        assertNull(mediaExtractor.processStdoutLine("[download]  42.7% of   4.50MiB at    1.50MiB/s ETA 00:01", listener))
        assertNull(mediaExtractor.processStdoutLine("[download] 100% of   4.50MiB in 00:00:03 at 1.50MiB/s", listener))

        assertEquals(listOf(0.0, 42.7, 100.0), reportedPercents)
    }

    @Test
    @DisplayName("yt-dlp 후처리 로그 라인을 감지해 단계 전환 콜백을 호출한다")
    fun `processStdoutLine detects post-process stage lines`() {
        val stages = mutableListOf<PostProcessStage>()
        val listener = object : ExtractionProgressListener {
            override fun onPostProcessStage(stage: PostProcessStage) {
                stages.add(stage)
            }
        }

        mediaExtractor.processStdoutLine("[ExtractAudio] Destination: /tmp/audio.mp3", listener)
        mediaExtractor.processStdoutLine("[Metadata] Adding metadata to \"/tmp/audio.mp3\"", listener)
        mediaExtractor.processStdoutLine("[ThumbnailsConvertor] Converting thumbnail to png...", listener)
        mediaExtractor.processStdoutLine("[EmbedThumbnail] ffmpeg: Adding thumbnail to \"/tmp/audio.mp3\"", listener)

        assertEquals(
            listOf(
                PostProcessStage.EXTRACT_AUDIO,
                PostProcessStage.METADATA,
                PostProcessStage.EMBED_THUMBNAIL,
                PostProcessStage.EMBED_THUMBNAIL
            ),
            stages
        )
    }

    @Test
    @DisplayName("yt-dlp 검색 JSON에서 영상 항목만 파싱하고 채널/재생목록 및 라이브 상태를 구분한다")
    fun `parseSearchResultsJson parses video entries and filters channels or playlists`() {
        val sampleJson = """
            {
              "entries": [
                {
                  "id": "dQw4w9WgXcQ",
                  "title": "Test Song MV",
                  "channel": "Test Channel",
                  "duration": 213.0,
                  "thumbnails": [
                    { "url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/default.jpg" },
                    { "url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg" }
                  ],
                  "ie_key": "Youtube"
                },
                {
                  "id": "UC1234567890",
                  "title": "Channel Entry",
                  "url": "https://www.youtube.com/channel/UC1234567890",
                  "ie_key": "YoutubeTab"
                },
                {
                  "id": "liveVideoId1",
                  "title": "24/7 Lofi Stream",
                  "uploader": "Lofi Uploader",
                  "live_status": "is_live",
                  "ie_key": "Youtube"
                }
              ]
            }
        """.trimIndent()

        val results = mediaExtractor.parseSearchResultsJson(sampleJson)

        assertEquals(2, results.size)

        assertEquals("dQw4w9WgXcQ", results[0].videoId)
        assertEquals("Test Song MV", results[0].title)
        assertEquals("Test Channel", results[0].channel)
        assertEquals(213L, results[0].durationSeconds)
        assertEquals("https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg", results[0].thumbnailUrl)
        assertEquals("https://www.youtube.com/watch?v=dQw4w9WgXcQ", results[0].url)
        assertEquals(false, results[0].isLive)

        assertEquals("liveVideoId1", results[1].videoId)
        assertEquals("Lofi Uploader", results[1].channel)
        assertNull(results[1].durationSeconds)
        assertEquals("https://i.ytimg.com/vi/liveVideoId1/hqdefault.jpg", results[1].thumbnailUrl)
        assertEquals(true, results[1].isLive)
    }

    @Test
    @DisplayName("빈 문자열이나 잘못된 JSON 입력 시 빈 목록을 반환한다")
    fun `parseSearchResultsJson returns empty list for blank or invalid json`() {
        assertEquals(emptyList<YouTubeSearchResultDto>(), mediaExtractor.parseSearchResultsJson(""))
        assertEquals(emptyList<YouTubeSearchResultDto>(), mediaExtractor.parseSearchResultsJson("{not-json"))
    }
}
