package com.musichub.backend.domain.lyrics

import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileDto
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileService
import com.musichub.backend.domain.music.UpdateMusicMetadataRequest
import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.domain.user.User
import com.musichub.backend.global.exception.RateLimitExceededException
import com.musichub.backend.global.ratelimit.RateLimiterService
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.BDDMockito.given
import org.mockito.Mockito
import org.mockito.Mockito.mock
import org.springframework.transaction.support.TransactionOperations
import java.io.ByteArrayInputStream
import java.io.File
import java.util.Optional

class LyricsAutoFetchServiceTest {

    private lateinit var musicFileRepository: MusicFileRepository
    private lateinit var musicFileService: MusicFileService
    private lateinit var storageService: StorageService
    private lateinit var lyricsQueryCleaner: LyricsQueryCleaner
    private lateinit var lrclibClient: LrclibClient
    private lateinit var geminiLyricsClient: GeminiLyricsClient
    private lateinit var audioChunker: AudioChunker
    private lateinit var lrcPostProcessor: LrcPostProcessor
    private lateinit var rateLimiterService: RateLimiterService
    private lateinit var service: LyricsAutoFetchService

    private val dummyUser = User(id = 1L, providerId = "u1", email = "u1@test.com")

    private fun <T> anyNonNull(fallback: T): T {
        Mockito.any<T>()
        return fallback
    }

    @BeforeEach
    fun setUp() {
        musicFileRepository = mock(MusicFileRepository::class.java)
        musicFileService = mock(MusicFileService::class.java)
        storageService = mock(StorageService::class.java)
        lyricsQueryCleaner = LyricsQueryCleaner()
        lrclibClient = mock(LrclibClient::class.java)
        geminiLyricsClient = mock(GeminiLyricsClient::class.java)
        audioChunker = mock(AudioChunker::class.java)
        lrcPostProcessor = LrcPostProcessor()
        rateLimiterService = RateLimiterService()

        service = LyricsAutoFetchService(
            musicFileRepository = musicFileRepository,
            musicFileService = musicFileService,
            storageService = storageService,
            lyricsQueryCleaner = lyricsQueryCleaner,
            lrclibClient = lrclibClient,
            geminiLyricsClient = geminiLyricsClient,
            audioChunker = audioChunker,
            lrcPostProcessor = lrcPostProcessor,
            rateLimiterService = rateLimiterService,
            transactionOperations = TransactionOperations.withoutTransaction(),
            rateLimitMaxRequests = 2L,
            rateLimitWindowMinutes = 10L,
            maxValidationRetries = 1
        )
    }

    private fun sampleTrack(id: Long = 10L, lyrics: String? = null): MusicFile = MusicFile(
        id = id,
        user = dummyUser,
        storageKey = "users/1/audio/song.mp3",
        fileName = "song.mp3",
        fileSize = 1024L,
        title = "Seigi",
        artist = "ZUTOMAYO",
        durationMs = 200_000L,
        lyrics = lyrics
    )

    @Test
    fun `Pass 1 LRCLIB hit auto-applies when track has empty lyrics`() {
        val track = sampleTrack(lyrics = null)
        val lrc = "[00:10.00]Hello"
        given(lrclibClient.findBestMatch(anyNonNull(emptyList()), Mockito.isNull(), Mockito.eq(200_000L)))
            .willReturn(
                LrclibLookupResult(
                    record = LrclibTrackRecord(trackName = "Seigi", artistName = "ZUTOMAYO"),
                    syncedLyrics = lrc,
                    plainLyrics = "Hello",
                    durationMismatched = false
                )
            )
        given(musicFileService.getMusicFile(1L, 10L)).willReturn(track)
        val updatedTrack = sampleTrack(lyrics = lrc)
        given(musicFileService.updateMetadata(Mockito.eq(1L), Mockito.eq(10L), anyNonNull(UpdateMusicMetadataRequest())))
            .willReturn(updatedTrack)
        given(musicFileService.toDto(updatedTrack)).willReturn(MusicFileDto.from(updatedTrack))

        val record = LyricsJobRecord(
            jobId = "job-1",
            userId = 1L,
            musicFileId = 10L,
            storageKey = track.storageKey,
            fileName = track.fileName,
            initialTitle = track.title,
            initialArtist = track.artist,
            album = null,
            durationMs = 200_000L,
            hadExistingLyrics = false,
            mode = LyricsFetchMode.ORIGINAL,
            applyStrategy = LyricsApplyStrategy.AUTO_IF_EMPTY
        )

        service.executeJob(record)
        val res = record.toResponse()
        assertEquals(LyricsFetchStage.COMPLETED, res.status)
        assertEquals(LyricsFetchSource.LRCLIB, res.source)
        assertTrue(res.autoApplied)
        assertEquals(lrc, res.previewLyrics)
        assertNotNull(res.musicFile)
    }

    @Test
    fun `Pass 1 hit returns preview without overwriting when track already has lyrics`() {
        val track = sampleTrack(lyrics = "Existing old lyrics")
        val lrc = "[00:10.00]New synced"
        given(lrclibClient.findBestMatch(anyNonNull(emptyList()), Mockito.isNull(), Mockito.eq(200_000L)))
            .willReturn(
                LrclibLookupResult(
                    record = LrclibTrackRecord(trackName = "Seigi", artistName = "ZUTOMAYO"),
                    syncedLyrics = lrc,
                    plainLyrics = "New synced",
                    durationMismatched = false
                )
            )

        val record = LyricsJobRecord(
            jobId = "job-2",
            userId = 1L,
            musicFileId = 10L,
            storageKey = track.storageKey,
            fileName = track.fileName,
            initialTitle = track.title,
            initialArtist = track.artist,
            album = null,
            durationMs = 200_000L,
            hadExistingLyrics = true,
            mode = LyricsFetchMode.ORIGINAL,
            applyStrategy = LyricsApplyStrategy.AUTO_IF_EMPTY
        )

        service.executeJob(record)
        val res = record.toResponse()
        assertEquals(LyricsFetchStage.COMPLETED, res.status)
        assertFalse(res.autoApplied)
        assertEquals(lrc, res.previewLyrics)
    }

    @Test
    fun `Pass 3 retries once with same model on validation failure and succeeds on retry`() {
        val track = sampleTrack(lyrics = null)
        given(lrclibClient.findBestMatch(anyNonNull(emptyList()), Mockito.isNull(), Mockito.eq(200_000L)))
            .willReturn(
                LrclibLookupResult(
                    record = LrclibTrackRecord(trackName = "Seigi", artistName = "ZUTOMAYO"),
                    syncedLyrics = null,
                    plainLyrics = "Line A\nLine B\nLine C",
                    durationMismatched = false
                )
            )
        given(geminiLyricsClient.isConfigured()).willReturn(true)
        given(storageService.getObject(track.storageKey)).willReturn(ByteArrayInputStream(byteArrayOf(1, 2, 3)))

        val dummyChunkFile = File.createTempFile("chunk-test-", ".mp3").apply { deleteOnExit() }
        val chunk50 = ChunkedAudioResult(
            totalDurationSec = 60.0,
            chunks = listOf(AudioChunk(0, dummyChunkFile, 0.0, 60.0))
        )
        val chunk30 = ChunkedAudioResult(
            totalDurationSec = 60.0,
            chunks = listOf(
                AudioChunk(0, dummyChunkFile, 0.0, 30.0),
                AudioChunk(1, dummyChunkFile, 27.0, 33.0)
            )
        )
        given(audioChunker.prepareChunks(anyNonNull(dummyChunkFile), anyNonNull(dummyChunkFile.parentFile), Mockito.eq(50.0), Mockito.eq(4.0)))
            .willReturn(chunk50)
        given(audioChunker.prepareChunks(anyNonNull(dummyChunkFile), anyNonNull(dummyChunkFile.parentFile), Mockito.eq(30.0), Mockito.eq(3.0)))
            .willReturn(chunk30)

        // First call returns inverted timestamps -> triggers LrcValidationException -> single retry succeeds
        given(
            geminiLyricsClient.alignChunkWithLyrics(
                chunkFile = anyNonNull(dummyChunkFile),
                chunkDurationSec = Mockito.anyDouble(),
                chunkStartSec = Mockito.anyDouble(),
                totalDurationSec = Mockito.anyDouble(),
                numberedLines = anyNonNull(emptyList())
            )
        ).willReturn(
            GeminiChunkAlignmentResponse(
                lines = listOf(
                    GeminiAlignedLine(0, 30.0),
                    GeminiAlignedLine(1, 10.0), // inverted!
                    GeminiAlignedLine(2, 40.0)
                )
            )
        ).willReturn(
            GeminiChunkAlignmentResponse(
                lines = listOf(
                    GeminiAlignedLine(0, 5.0),
                    GeminiAlignedLine(1, 15.0)
                )
            )
        ).willReturn(
            GeminiChunkAlignmentResponse(
                lines = listOf(
                    GeminiAlignedLine(2, 8.0) // 27 + 8 = 35s
                )
            )
        )

        given(musicFileService.getMusicFile(1L, 10L)).willReturn(track)
        val updatedTrack = sampleTrack(lyrics = "[by:Musichub AI]\n[00:05.00]Line A\n[00:15.00]Line B\n[00:35.00]Line C")
        given(musicFileService.updateMetadata(Mockito.eq(1L), Mockito.eq(10L), anyNonNull(UpdateMusicMetadataRequest())))
            .willReturn(updatedTrack)
        given(musicFileService.toDto(updatedTrack)).willReturn(MusicFileDto.from(updatedTrack))

        val record = LyricsJobRecord(
            jobId = "job-3",
            userId = 1L,
            musicFileId = 10L,
            storageKey = track.storageKey,
            fileName = track.fileName,
            initialTitle = track.title,
            initialArtist = track.artist,
            album = null,
            durationMs = 200_000L,
            hadExistingLyrics = false,
            mode = LyricsFetchMode.ORIGINAL,
            applyStrategy = LyricsApplyStrategy.AUTO_IF_EMPTY
        )

        service.executeJob(record)
        val res = record.toResponse()
        assertEquals(LyricsFetchStage.COMPLETED, res.status)
        assertTrue(res.previewLyrics!!.contains("[00:35.00]Line C"))
    }

    @Test
    fun `startAutoFetch blocks all lookups once unified rate limit is exhausted`() {
        val track1 = sampleTrack(id = 10L)
        val track2 = sampleTrack(id = 11L)
        val track3 = sampleTrack(id = 12L)

        given(musicFileRepository.findByIdAndUserId(10L, 1L)).willReturn(Optional.of(track1))
        given(musicFileRepository.findByIdAndUserId(11L, 1L)).willReturn(Optional.of(track2))
        given(musicFileRepository.findByIdAndUserId(12L, 1L)).willReturn(Optional.of(track3))

        // Prevent async threads from failing unexpectedly
        given(lrclibClient.findBestMatch(anyNonNull(emptyList()), Mockito.isNull(), Mockito.eq(200_000L))).willReturn(null)

        service.startAutoFetch(1L, 10L, LyricsAutoFetchRequest())
        service.startAutoFetch(1L, 11L, LyricsAutoFetchRequest())

        val quota = service.getQuota(1L)
        assertEquals(0L, quota.remaining)
        assertEquals(2L, quota.limit)
        assertTrue(quota.resetAfterSeconds >= 1L)

        assertThrows(RateLimitExceededException::class.java) {
            service.startAutoFetch(1L, 12L, LyricsAutoFetchRequest())
        }
    }

    @Test
    fun `retryJob resumes from failed stage and chunk without consuming quota even when exhausted`() {
        val track1 = sampleTrack(id = 10L)
        given(musicFileRepository.findByIdAndUserId(10L, 1L)).willReturn(Optional.of(track1))
        given(lrclibClient.findBestMatch(anyNonNull(emptyList()), Mockito.isNull(), Mockito.eq(200_000L)))
            .willReturn(
                LrclibLookupResult(
                    record = LrclibTrackRecord(trackName = "Seigi", artistName = "ZUTOMAYO"),
                    syncedLyrics = null,
                    plainLyrics = "Line A\nLine B",
                    durationMismatched = false
                )
            )
        given(geminiLyricsClient.isConfigured()).willReturn(true)
        given(storageService.getObject(track1.storageKey)).willReturn(ByteArrayInputStream(byteArrayOf(1, 2, 3)))

        val dummyChunkFile = File.createTempFile("retry-chunk-", ".mp3").apply { deleteOnExit() }
        val twoChunks = ChunkedAudioResult(
            totalDurationSec = 90.0,
            chunks = listOf(
                AudioChunk(0, dummyChunkFile, 0.0, 50.0),
                AudioChunk(1, dummyChunkFile, 46.0, 44.0)
            )
        )
        given(audioChunker.prepareChunks(anyNonNull(dummyChunkFile), anyNonNull(dummyChunkFile.parentFile), Mockito.eq(50.0), Mockito.eq(4.0)))
            .willReturn(twoChunks)

        // Chunk 0 succeeds; chunk 1 fails with 503; retry succeeds on chunk 1
        given(
            geminiLyricsClient.alignChunkWithLyrics(
                chunkFile = anyNonNull(dummyChunkFile),
                chunkDurationSec = Mockito.anyDouble(),
                chunkStartSec = Mockito.anyDouble(),
                totalDurationSec = Mockito.anyDouble(),
                numberedLines = anyNonNull(emptyList())
            )
        )
            .willReturn(GeminiChunkAlignmentResponse(lines = listOf(GeminiAlignedLine(0, 10.0))))
            .willThrow(IllegalStateException("AI 서버에 일시적으로 요청이 몰려 처리하지 못했습니다 (503)."))
            .willReturn(GeminiChunkAlignmentResponse(lines = listOf(GeminiAlignedLine(1, 14.0))))

        given(musicFileService.getMusicFile(1L, 10L)).willReturn(track1)
        val updatedTrack = sampleTrack(lyrics = "[by:Musichub AI]\n[00:10.00]Line A\n[01:00.00]Line B")
        given(musicFileService.updateMetadata(Mockito.eq(1L), Mockito.eq(10L), anyNonNull(UpdateMusicMetadataRequest())))
            .willReturn(updatedTrack)
        given(musicFileService.toDto(updatedTrack)).willReturn(MusicFileDto.from(updatedTrack))

        // Exhaust both quota slots (track1 uses #1, direct limiter acquire uses #2)
        val initialJob = service.startAutoFetch(1L, 10L, LyricsAutoFetchRequest())
        rateLimiterService.tryAcquireWithStatus(
            key = "ratelimit:lyrics-autofetch:1",
            maxRequests = 2L,
            window = java.time.Duration.ofMinutes(10)
        )
        assertEquals(0L, service.getQuota(1L).remaining)

        // Wait briefly for initial async job to hit FAILED at ALIGNING_TIMELINE
        var polled = service.getJobStatus(1L, initialJob.jobId)
        val deadline = System.currentTimeMillis() + 3000L
        while (polled.status != LyricsFetchStage.FAILED && System.currentTimeMillis() < deadline) {
            Thread.sleep(20)
            polled = service.getJobStatus(1L, initialJob.jobId)
        }
        assertEquals(LyricsFetchStage.FAILED, polled.status)

        // Retry with 0 remaining quota: should NOT throw RateLimitExceededException and must keep remaining == 0
        val retried = service.retryJob(1L, initialJob.jobId)
        assertEquals(initialJob.jobId, retried.jobId)
        assertEquals(0L, service.getQuota(1L).remaining)

        val retryDeadline = System.currentTimeMillis() + 3000L
        var finalRes = service.getJobStatus(1L, initialJob.jobId)
        while (finalRes.status != LyricsFetchStage.COMPLETED && finalRes.status != LyricsFetchStage.FAILED && System.currentTimeMillis() < retryDeadline) {
            Thread.sleep(20)
            finalRes = service.getJobStatus(1L, initialJob.jobId)
        }
        assertEquals(LyricsFetchStage.COMPLETED, finalRes.status)
        assertTrue(finalRes.previewLyrics!!.contains("[01:00.00]Line B"))

        // LRCLIB and AudioChunker must only have been invoked once for track1 (resumed from ALIGNING_TIMELINE + chunk 1)
        Mockito.verify(storageService, Mockito.times(1)).getObject(track1.storageKey)
        Mockito.verify(geminiLyricsClient, Mockito.times(3)).alignChunkWithLyrics(
            chunkFile = anyNonNull(dummyChunkFile),
            chunkDurationSec = Mockito.anyDouble(),
            chunkStartSec = Mockito.anyDouble(),
            totalDurationSec = Mockito.anyDouble(),
            numberedLines = anyNonNull(emptyList())
        )

        // Completed jobs cannot be retried again without a new startAutoFetch
        assertThrows(IllegalStateException::class.java) {
            service.retryJob(1L, initialJob.jobId)
        }
    }

    @Test
    fun `Pass 2_5 identifies song from audio chunk and returns synced LRCLIB lyrics without full alignment`() {
        val track = MusicFile(
            id = 20L,
            user = dummyUser,
            storageKey = "users/1/audio/unknown_01.mp3",
            fileName = "unknown_01.mp3",
            fileSize = 1024L,
            title = null,
            artist = null,
            durationMs = 200_000L,
            lyrics = null
        )
        val syncedLrc = "[00:12.00]Discovered lyric line"

        given(geminiLyricsClient.isConfigured()).willReturn(true)
        given(geminiLyricsClient.normalizeSearchQueries(Mockito.anyString(), Mockito.isNull()))
            .willReturn(emptyList())
        given(storageService.getObject(track.storageKey)).willReturn(ByteArrayInputStream(byteArrayOf(1, 2, 3)))

        val dummyChunkFile = File.createTempFile("identify-chunk-", ".mp3").apply { deleteOnExit() }
        val twoChunks = ChunkedAudioResult(
            totalDurationSec = 90.0,
            chunks = listOf(
                AudioChunk(0, dummyChunkFile, 0.0, 50.0),
                AudioChunk(1, dummyChunkFile, 46.0, 44.0)
            )
        )
        given(audioChunker.prepareChunks(anyNonNull(dummyChunkFile), anyNonNull(dummyChunkFile.parentFile), Mockito.eq(50.0), Mockito.eq(4.0)))
            .willReturn(twoChunks)

        // Pass 1 misses for unknown_01; Pass 2.5 hits for newly discovered ZUTOMAYO - Seigi
        given(lrclibClient.findBestMatch(anyNonNull(emptyList()), Mockito.any(), Mockito.eq(200_000L)))
            .willAnswer { invocation ->
                @Suppress("UNCHECKED_CAST")
                val queries = invocation.getArgument<List<LyricsSearchQuery>>(0)
                if (queries.any { it.title == "Seigi" && it.artist == "ZUTOMAYO" }) {
                    LrclibLookupResult(
                        record = LrclibTrackRecord(trackName = "Seigi", artistName = "ZUTOMAYO"),
                        syncedLyrics = syncedLrc,
                        plainLyrics = "Discovered lyric line",
                        durationMismatched = false
                    )
                } else {
                    null
                }
            }

        given(
            geminiLyricsClient.identifySongAndSearchLyricsWithAudio(
                chunkFile = anyNonNull(dummyChunkFile),
                hintTitle = Mockito.anyString(),
                hintArtist = Mockito.isNull(),
                durationSec = Mockito.anyDouble()
            )
        ).willReturn(
            GeminiAudioSongIdentificationResult(
                identified = true,
                title = "Seigi",
                artist = "ZUTOMAYO",
                searchCandidates = listOf(GeminiQueryCandidate(artist = "ZUTOMAYO", title = "Seigi")),
                found = false
            )
        )

        given(musicFileService.getMusicFile(1L, 20L)).willReturn(track)
        val updatedTrack = sampleTrack(id = 20L, lyrics = syncedLrc)
        given(musicFileService.updateMetadata(Mockito.eq(1L), Mockito.eq(20L), anyNonNull(UpdateMusicMetadataRequest())))
            .willReturn(updatedTrack)
        given(musicFileService.toDto(updatedTrack)).willReturn(MusicFileDto.from(updatedTrack))

        val record = LyricsJobRecord(
            jobId = "job-identify-1",
            userId = 1L,
            musicFileId = 20L,
            storageKey = track.storageKey,
            fileName = track.fileName,
            initialTitle = null,
            initialArtist = null,
            album = null,
            durationMs = 200_000L,
            hadExistingLyrics = false,
            mode = LyricsFetchMode.ORIGINAL,
            applyStrategy = LyricsApplyStrategy.AUTO_IF_EMPTY
        )

        service.executeJob(record)
        val res = record.toResponse()
        assertEquals(LyricsFetchStage.COMPLETED, res.status)
        assertEquals(LyricsFetchSource.LRCLIB_AUDIO_IDENTIFIED, res.source)
        assertEquals(syncedLrc, res.previewLyrics)
        assertTrue(res.autoApplied)

        Mockito.verify(geminiLyricsClient, Mockito.never()).alignChunkWithLyrics(
            chunkFile = anyNonNull(dummyChunkFile),
            chunkDurationSec = Mockito.anyDouble(),
            chunkStartSec = Mockito.anyDouble(),
            totalDurationSec = Mockito.anyDouble(),
            numberedLines = anyNonNull(emptyList())
        )
        Mockito.verify(geminiLyricsClient, Mockito.never()).transcribeAndAlignChunk(
            chunkFile = anyNonNull(dummyChunkFile),
            chunkDurationSec = Mockito.anyDouble(),
            title = Mockito.anyString(),
            artist = Mockito.any()
        )
    }

    @Test
    fun `Pass 2_5 skips redundant LRCLIB lookup when identified query already tried`() {
        val track = sampleTrack(lyrics = null)
        given(lrclibClient.findBestMatch(anyNonNull(emptyList()), Mockito.any(), Mockito.eq(200_000L)))
            .willReturn(null)
        given(geminiLyricsClient.isConfigured()).willReturn(true)
        given(geminiLyricsClient.normalizeSearchQueries(Mockito.anyString(), Mockito.any()))
            .willReturn(emptyList())
        given(storageService.getObject(track.storageKey)).willReturn(ByteArrayInputStream(byteArrayOf(1, 2, 3)))

        val dummyChunkFile = File.createTempFile("dup-guard-chunk-", ".mp3").apply { deleteOnExit() }
        val oneChunk = ChunkedAudioResult(
            totalDurationSec = 45.0,
            chunks = listOf(AudioChunk(0, dummyChunkFile, 0.0, 45.0))
        )
        given(audioChunker.prepareChunks(anyNonNull(dummyChunkFile), anyNonNull(dummyChunkFile.parentFile), Mockito.eq(50.0), Mockito.eq(4.0)))
            .willReturn(oneChunk)

        given(
            geminiLyricsClient.identifySongAndSearchLyricsWithAudio(
                chunkFile = anyNonNull(dummyChunkFile),
                hintTitle = Mockito.anyString(),
                hintArtist = Mockito.any(),
                durationSec = Mockito.anyDouble()
            )
        ).willReturn(
            GeminiAudioSongIdentificationResult(
                identified = true,
                title = "Seigi",
                artist = "ZUTOMAYO",
                searchCandidates = listOf(GeminiQueryCandidate(artist = "ZUTOMAYO", title = "Seigi")),
                found = true,
                lines = listOf("Line A")
            )
        )
        given(
            geminiLyricsClient.alignChunkWithLyrics(
                chunkFile = anyNonNull(dummyChunkFile),
                chunkDurationSec = Mockito.anyDouble(),
                chunkStartSec = Mockito.anyDouble(),
                totalDurationSec = Mockito.anyDouble(),
                numberedLines = anyNonNull(emptyList())
            )
        ).willReturn(GeminiChunkAlignmentResponse(lines = listOf(GeminiAlignedLine(0, 8.0))))

        given(musicFileService.getMusicFile(1L, 10L)).willReturn(track)
        val updatedTrack = sampleTrack(lyrics = "[by:Musichub AI]\n[00:08.00]Line A")
        given(musicFileService.updateMetadata(Mockito.eq(1L), Mockito.eq(10L), anyNonNull(UpdateMusicMetadataRequest())))
            .willReturn(updatedTrack)
        given(musicFileService.toDto(updatedTrack)).willReturn(MusicFileDto.from(updatedTrack))

        val record = LyricsJobRecord(
            jobId = "job-dup-guard",
            userId = 1L,
            musicFileId = 10L,
            storageKey = track.storageKey,
            fileName = track.fileName,
            initialTitle = track.title,
            initialArtist = track.artist,
            album = null,
            durationMs = 200_000L,
            hadExistingLyrics = false,
            mode = LyricsFetchMode.ORIGINAL,
            applyStrategy = LyricsApplyStrategy.AUTO_IF_EMPTY
        )

        service.executeJob(record)
        val res = record.toResponse()
        assertEquals(LyricsFetchStage.COMPLETED, res.status)
        assertEquals(LyricsFetchSource.AI_AUDIO, res.source)

        // Only Pass 1 invoked findBestMatch (Pass 2 had empty candidates, Pass 2.5 skipped duplicate query)
        Mockito.verify(lrclibClient, Mockito.times(1)).findBestMatch(anyNonNull(emptyList()), Mockito.any(), Mockito.eq(200_000L))
    }

    @Test
    fun `Pass 3 advances sliding cursor window so later chunks exclude earlier lines`() {
        val track = sampleTrack(lyrics = null)
        val eightLines = (0 until 8).joinToString("\n") { "Line $it" }
        given(lrclibClient.findBestMatch(anyNonNull(emptyList()), Mockito.isNull(), Mockito.eq(200_000L)))
            .willReturn(
                LrclibLookupResult(
                    record = LrclibTrackRecord(trackName = "Seigi", artistName = "ZUTOMAYO"),
                    syncedLyrics = null,
                    plainLyrics = eightLines,
                    durationMismatched = false
                )
            )
        given(geminiLyricsClient.isConfigured()).willReturn(true)
        given(storageService.getObject(track.storageKey)).willReturn(ByteArrayInputStream(byteArrayOf(1, 2, 3)))

        val dummyChunkFile = File.createTempFile("cursor-chunk-", ".mp3").apply { deleteOnExit() }
        val twoChunks = ChunkedAudioResult(
            totalDurationSec = 90.0,
            chunks = listOf(
                AudioChunk(0, dummyChunkFile, 0.0, 50.0),
                AudioChunk(1, dummyChunkFile, 46.0, 44.0)
            )
        )
        given(audioChunker.prepareChunks(anyNonNull(dummyChunkFile), anyNonNull(dummyChunkFile.parentFile), Mockito.eq(50.0), Mockito.eq(4.0)))
            .willReturn(twoChunks)

        val observedCandidateStarts = mutableListOf<Int>()
        given(
            geminiLyricsClient.alignChunkWithLyrics(
                chunkFile = anyNonNull(dummyChunkFile),
                chunkDurationSec = Mockito.anyDouble(),
                chunkStartSec = Mockito.anyDouble(),
                totalDurationSec = Mockito.anyDouble(),
                numberedLines = anyNonNull(emptyList())
            )
        ).willAnswer { invocation ->
            @Suppress("UNCHECKED_CAST")
            val candidates = invocation.getArgument<List<Pair<Int, String>>>(4)
            observedCandidateStarts.add(candidates.first().first)
            if (observedCandidateStarts.size == 1) {
                GeminiChunkAlignmentResponse(
                    lines = (0..5).map { idx -> GeminiAlignedLine(idx, (idx + 1) * 6.0) }
                )
            } else {
                GeminiChunkAlignmentResponse(
                    lines = listOf(
                        GeminiAlignedLine(6, 5.0),
                        GeminiAlignedLine(7, 12.0)
                    )
                )
            }
        }

        given(musicFileService.getMusicFile(1L, 10L)).willReturn(track)
        val updatedTrack = sampleTrack(lyrics = "[by:Musichub AI]\n[00:06.00]Line 0")
        given(musicFileService.updateMetadata(Mockito.eq(1L), Mockito.eq(10L), anyNonNull(UpdateMusicMetadataRequest())))
            .willReturn(updatedTrack)
        given(musicFileService.toDto(updatedTrack)).willReturn(MusicFileDto.from(updatedTrack))

        val record = LyricsJobRecord(
            jobId = "job-sliding-cursor",
            userId = 1L,
            musicFileId = 10L,
            storageKey = track.storageKey,
            fileName = track.fileName,
            initialTitle = track.title,
            initialArtist = track.artist,
            album = null,
            durationMs = 200_000L,
            hadExistingLyrics = false,
            mode = LyricsFetchMode.ORIGINAL,
            applyStrategy = LyricsApplyStrategy.AUTO_IF_EMPTY
        )

        service.executeJob(record)
        val res = record.toResponse()
        assertEquals(LyricsFetchStage.COMPLETED, res.status)
        // Chunk 0 matched 0..5 -> cursor=5 -> chunk 1 windowStart = max(0, 5 - 3) = 2
        assertEquals(listOf(0, 2), observedCandidateStarts)
    }

    @Test
    fun `Pass 3 falls back to direct audio transcription when 30s alignment retry still fails validation`() {
        val track = sampleTrack(lyrics = null)
        given(lrclibClient.findBestMatch(anyNonNull(emptyList()), Mockito.isNull(), Mockito.eq(200_000L)))
            .willReturn(
                LrclibLookupResult(
                    record = LrclibTrackRecord(trackName = "Seigi", artistName = "ZUTOMAYO"),
                    syncedLyrics = null,
                    plainLyrics = "Line A\nLine B\nLine C",
                    durationMismatched = false
                )
            )
        given(geminiLyricsClient.isConfigured()).willReturn(true)
        given(storageService.getObject(track.storageKey)).willReturn(ByteArrayInputStream(byteArrayOf(1, 2, 3)))

        val dummyChunkFile = File.createTempFile("fallback-chunk-", ".mp3").apply { deleteOnExit() }
        val chunk50 = ChunkedAudioResult(
            totalDurationSec = 60.0,
            chunks = listOf(AudioChunk(0, dummyChunkFile, 0.0, 60.0))
        )
        val chunk30 = ChunkedAudioResult(
            totalDurationSec = 60.0,
            chunks = listOf(
                AudioChunk(0, dummyChunkFile, 0.0, 30.0),
                AudioChunk(1, dummyChunkFile, 27.0, 33.0)
            )
        )
        given(audioChunker.prepareChunks(anyNonNull(dummyChunkFile), anyNonNull(dummyChunkFile.parentFile), Mockito.eq(50.0), Mockito.eq(4.0)))
            .willReturn(chunk50)
        given(audioChunker.prepareChunks(anyNonNull(dummyChunkFile), anyNonNull(dummyChunkFile.parentFile), Mockito.eq(30.0), Mockito.eq(3.0)))
            .willReturn(chunk30)

        // Both 50s alignment and 30s retry alignment fail timeline validation with inversions
        given(
            geminiLyricsClient.alignChunkWithLyrics(
                chunkFile = anyNonNull(dummyChunkFile),
                chunkDurationSec = Mockito.anyDouble(),
                chunkStartSec = Mockito.anyDouble(),
                totalDurationSec = Mockito.anyDouble(),
                numberedLines = anyNonNull(emptyList())
            )
        ).willReturn(
            GeminiChunkAlignmentResponse(
                lines = listOf(
                    GeminiAlignedLine(0, 30.0),
                    GeminiAlignedLine(1, 10.0),
                    GeminiAlignedLine(2, 40.0)
                )
            )
        ).willReturn(
            GeminiChunkAlignmentResponse(
                lines = listOf(
                    GeminiAlignedLine(0, 20.0),
                    GeminiAlignedLine(1, 5.0)
                )
            )
        ).willReturn(
            GeminiChunkAlignmentResponse(
                lines = listOf(
                    GeminiAlignedLine(2, 10.0)
                )
            )
        )

        given(
            geminiLyricsClient.transcribeAndAlignChunk(
                chunkFile = anyNonNull(dummyChunkFile),
                chunkDurationSec = Mockito.anyDouble(),
                title = Mockito.anyString(),
                artist = Mockito.any()
            )
        ).willReturn(
            GeminiChunkTranscriptionResponse(
                instrumental = false,
                lines = listOf(
                    GeminiTranscribedLine(5.0, "Vocal A"),
                    GeminiTranscribedLine(15.0, "Vocal B")
                )
            )
        ).willReturn(
            GeminiChunkTranscriptionResponse(
                instrumental = false,
                lines = listOf(
                    GeminiTranscribedLine(8.0, "Vocal C") // 27 + 8 = 35s
                )
            )
        )

        given(musicFileService.getMusicFile(1L, 10L)).willReturn(track)
        val updatedTrack = sampleTrack(lyrics = "[by:Musichub AI]\n[00:05.00]Vocal A")
        given(musicFileService.updateMetadata(Mockito.eq(1L), Mockito.eq(10L), anyNonNull(UpdateMusicMetadataRequest())))
            .willReturn(updatedTrack)
        given(musicFileService.toDto(updatedTrack)).willReturn(MusicFileDto.from(updatedTrack))

        val record = LyricsJobRecord(
            jobId = "job-option-b-fallback",
            userId = 1L,
            musicFileId = 10L,
            storageKey = track.storageKey,
            fileName = track.fileName,
            initialTitle = track.title,
            initialArtist = track.artist,
            album = null,
            durationMs = 200_000L,
            hadExistingLyrics = false,
            mode = LyricsFetchMode.ORIGINAL,
            applyStrategy = LyricsApplyStrategy.AUTO_IF_EMPTY
        )

        service.executeJob(record)
        val res = record.toResponse()
        assertEquals(LyricsFetchStage.COMPLETED, res.status)
        assertEquals(LyricsFetchSource.AI_AUDIO, res.source)
        assertTrue(res.previewLyrics!!.contains("[00:05.00]Vocal A"))
        assertTrue(res.previewLyrics!!.contains("[00:35.00]Vocal C"))
        Mockito.verify(geminiLyricsClient, Mockito.times(2)).transcribeAndAlignChunk(
            chunkFile = anyNonNull(dummyChunkFile),
            chunkDurationSec = Mockito.anyDouble(),
            title = Mockito.anyString(),
            artist = Mockito.any()
        )
    }

    @Test
    fun `AI_AUDIO_ONLY strategy skips all DB lookups and runs direct audio transcription`() {
        val track = sampleTrack(lyrics = null)
        given(geminiLyricsClient.isConfigured()).willReturn(true)
        given(storageService.getObject(track.storageKey)).willReturn(ByteArrayInputStream(byteArrayOf(1, 2, 3)))

        val dummyChunkFile = File.createTempFile("ai-only-chunk-", ".mp3").apply { deleteOnExit() }
        val oneChunk = ChunkedAudioResult(
            totalDurationSec = 45.0,
            chunks = listOf(AudioChunk(0, dummyChunkFile, 0.0, 45.0))
        )
        given(audioChunker.prepareChunks(anyNonNull(dummyChunkFile), anyNonNull(dummyChunkFile.parentFile), Mockito.eq(50.0), Mockito.eq(4.0)))
            .willReturn(oneChunk)
        given(
            geminiLyricsClient.transcribeAndAlignChunk(
                chunkFile = anyNonNull(dummyChunkFile),
                chunkDurationSec = Mockito.anyDouble(),
                title = Mockito.anyString(),
                artist = Mockito.any()
            )
        ).willReturn(
            GeminiChunkTranscriptionResponse(
                instrumental = false,
                lines = listOf(
                    GeminiTranscribedLine(4.0, "Direct AI line 1"),
                    GeminiTranscribedLine(12.0, "Direct AI line 2")
                )
            )
        )

        val record = LyricsJobRecord(
            jobId = "job-ai-only",
            userId = 1L,
            musicFileId = 10L,
            storageKey = track.storageKey,
            fileName = track.fileName,
            initialTitle = track.title,
            initialArtist = track.artist,
            album = null,
            durationMs = 200_000L,
            hadExistingLyrics = false,
            mode = LyricsFetchMode.ORIGINAL,
            applyStrategy = LyricsApplyStrategy.PREVIEW_ONLY,
            strategy = LyricsFetchStrategy.AI_AUDIO_ONLY
        )

        service.executeJob(record)
        val res = record.toResponse()
        assertEquals(LyricsFetchStage.COMPLETED, res.status)
        assertEquals(LyricsFetchStrategy.AI_AUDIO_ONLY, res.strategy)
        assertEquals(LyricsFetchSource.AI_AUDIO, res.source)
        assertFalse(res.autoApplied)
        assertFalse(res.hadExistingLyrics)
        assertTrue(res.previewLyrics!!.contains("[00:04.00]Direct AI line 1"))
        assertEquals(
            LyricsStepStatus.SKIPPED,
            res.steps.first { it.stage == LyricsFetchStage.SEARCHING_DB }.status
        )
        assertEquals(
            LyricsStepStatus.SKIPPED,
            res.steps.first { it.stage == LyricsFetchStage.NORMALIZING_QUERY }.status
        )

        Mockito.verify(lrclibClient, Mockito.never()).findBestMatch(anyNonNull(emptyList()), Mockito.any(), Mockito.any())
        Mockito.verify(geminiLyricsClient, Mockito.never()).normalizeSearchQueries(Mockito.anyString(), Mockito.any())
        Mockito.verify(geminiLyricsClient, Mockito.never()).identifySongAndSearchLyricsWithAudio(
            chunkFile = anyNonNull(dummyChunkFile),
            hintTitle = Mockito.any(),
            hintArtist = Mockito.any(),
            durationSec = Mockito.any()
        )
    }

    @Test
    fun `Pass 2_5 plain lyrics DB match records LRCLIB_AUDIO_IDENTIFIED after alignment`() {
        val track = MusicFile(
            id = 21L,
            user = dummyUser,
            storageKey = "users/1/audio/unknown_02.mp3",
            fileName = "unknown_02.mp3",
            fileSize = 1024L,
            title = null,
            artist = null,
            durationMs = 200_000L,
            lyrics = null
        )

        given(geminiLyricsClient.isConfigured()).willReturn(true)
        given(geminiLyricsClient.normalizeSearchQueries(Mockito.anyString(), Mockito.isNull()))
            .willReturn(emptyList())
        given(storageService.getObject(track.storageKey)).willReturn(ByteArrayInputStream(byteArrayOf(1, 2, 3)))

        val dummyChunkFile = File.createTempFile("identify-plain-chunk-", ".mp3").apply { deleteOnExit() }
        val oneChunk = ChunkedAudioResult(
            totalDurationSec = 45.0,
            chunks = listOf(AudioChunk(0, dummyChunkFile, 0.0, 45.0))
        )
        given(audioChunker.prepareChunks(anyNonNull(dummyChunkFile), anyNonNull(dummyChunkFile.parentFile), Mockito.eq(50.0), Mockito.eq(4.0)))
            .willReturn(oneChunk)

        given(lrclibClient.findBestMatch(anyNonNull(emptyList()), Mockito.any(), Mockito.eq(200_000L)))
            .willAnswer { invocation ->
                @Suppress("UNCHECKED_CAST")
                val queries = invocation.getArgument<List<LyricsSearchQuery>>(0)
                if (queries.any { it.title == "Seigi" && it.artist == "ZUTOMAYO" }) {
                    LrclibLookupResult(
                        record = LrclibTrackRecord(trackName = "Seigi", artistName = "ZUTOMAYO"),
                        syncedLyrics = null,
                        plainLyrics = "Identified plain line",
                        durationMismatched = false
                    )
                } else {
                    null
                }
            }

        given(
            geminiLyricsClient.identifySongAndSearchLyricsWithAudio(
                chunkFile = anyNonNull(dummyChunkFile),
                hintTitle = Mockito.anyString(),
                hintArtist = Mockito.isNull(),
                durationSec = Mockito.anyDouble()
            )
        ).willReturn(
            GeminiAudioSongIdentificationResult(
                identified = true,
                title = "Seigi",
                artist = "ZUTOMAYO",
                searchCandidates = listOf(GeminiQueryCandidate(artist = "ZUTOMAYO", title = "Seigi")),
                found = false
            )
        )
        given(
            geminiLyricsClient.alignChunkWithLyrics(
                chunkFile = anyNonNull(dummyChunkFile),
                chunkDurationSec = Mockito.anyDouble(),
                chunkStartSec = Mockito.anyDouble(),
                totalDurationSec = Mockito.anyDouble(),
                numberedLines = anyNonNull(emptyList())
            )
        ).willReturn(GeminiChunkAlignmentResponse(lines = listOf(GeminiAlignedLine(0, 7.0))))

        val record = LyricsJobRecord(
            jobId = "job-identify-plain",
            userId = 1L,
            musicFileId = 21L,
            storageKey = track.storageKey,
            fileName = track.fileName,
            initialTitle = null,
            initialArtist = null,
            album = null,
            durationMs = 200_000L,
            hadExistingLyrics = false,
            mode = LyricsFetchMode.ORIGINAL,
            applyStrategy = LyricsApplyStrategy.PREVIEW_ONLY
        )

        service.executeJob(record)
        val res = record.toResponse()
        assertEquals(LyricsFetchStage.COMPLETED, res.status)
        assertEquals(LyricsFetchSource.LRCLIB_AUDIO_IDENTIFIED, res.source)
        assertFalse(res.autoApplied)
        assertTrue(res.previewLyrics!!.contains("[00:07.00]Identified plain line"))
    }
}
