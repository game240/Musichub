package com.musichub.backend.domain.editor

import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileDto
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileService
import com.musichub.backend.domain.music.TagSyncStatus
import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.domain.user.User
import com.musichub.backend.domain.user.UserRepository
import com.musichub.backend.global.exception.RateLimitExceededException
import com.musichub.backend.global.ratelimit.RateLimiterService
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.BDDMockito.given
import org.mockito.BDDMockito.never
import org.mockito.BDDMockito.times
import org.mockito.BDDMockito.verify
import org.mockito.Mockito
import org.mockito.Mockito.mock
import java.io.ByteArrayInputStream
import java.io.File
import java.io.InputStream
import java.time.Duration
import java.util.Optional
import java.util.concurrent.Executor

class AudioEditorServiceTest {

    private lateinit var musicFileRepository: MusicFileRepository
    private lateinit var userRepository: UserRepository
    private lateinit var storageService: StorageService
    private lateinit var musicFileService: MusicFileService
    private lateinit var audioEditorEngine: AudioEditorEngine
    private lateinit var rateLimiterService: RateLimiterService
    private lateinit var audioEditorService: AudioEditorService

    private val dummyUser = User(id = 1L, providerId = "d", email = "d@test.com")
    private val dummyMusicFile = MusicFile(
        id = 10L,
        user = dummyUser,
        storageKey = "users/1/audio/d.mp3",
        fileName = "d.mp3",
        fileSize = 1L
    )

    private fun <T> eqNonNull(value: T): T {
        Mockito.eq(value)
        return value
    }

    private fun anyDuration(): Duration {
        Mockito.any(Duration::class.java)
        return Duration.ZERO
    }

    private fun anyUser(): User {
        Mockito.any(User::class.java)
        return dummyUser
    }

    private fun anyMusicFile(): MusicFile {
        Mockito.any(MusicFile::class.java)
        return dummyMusicFile
    }

    private fun anyFile(): File {
        Mockito.any(File::class.java)
        return File("dummy")
    }

    private fun anyInputStream(): InputStream {
        Mockito.any(InputStream::class.java)
        return ByteArrayInputStream(ByteArray(0))
    }

    private fun anyOptions(): AudioEditRenderOptions {
        Mockito.any(AudioEditRenderOptions::class.java)
        return AudioEditRenderOptions(0L, 1000L)
    }

    @BeforeEach
    fun setUp() {
        musicFileRepository = mock(MusicFileRepository::class.java)
        userRepository = mock(UserRepository::class.java)
        storageService = mock(StorageService::class.java)
        musicFileService = mock(MusicFileService::class.java)
        audioEditorEngine = mock(AudioEditorEngine::class.java)
        rateLimiterService = mock(RateLimiterService::class.java)

        given(
            rateLimiterService.tryAcquire(
                Mockito.anyString(),
                Mockito.anyLong(),
                anyDuration()
            )
        ).willReturn(true)

        val directExecutor = Executor { runnable -> runnable.run() }

        audioEditorService = AudioEditorService(
            musicFileRepository = musicFileRepository,
            userRepository = userRepository,
            storageService = storageService,
            musicFileService = musicFileService,
            audioEditorEngine = audioEditorEngine,
            rateLimiterService = rateLimiterService,
            systemMaxBytes = 10_000_000_000L,
            perUserMaxBytes = 2_000_000_000L,
            backgroundExecutor = directExecutor
        )
    }

    @Test
    fun `getWaveform returns cached waveform without downloading from R2 on subsequent call`() {
        val user = User(id = 1L, providerId = "p", email = "user@test.com")
        val musicFile = MusicFile(
            id = 10L,
            user = user,
            storageKey = "users/1/audio/orig.mp3",
            fileName = "song.mp3",
            fileSize = 1000L,
            durationMs = 120_000L
        )

        given(musicFileRepository.findByIdAndUserId(10L, 1L)).willReturn(Optional.of(musicFile))
        given(storageService.generatePresignedGetUrl("users/1/audio/orig.mp3"))
            .willReturn("https://r2.example.com/orig.mp3")
        given(storageService.getObject("users/1/audio/orig.mp3"))
            .willAnswer { ByteArrayInputStream(byteArrayOf(1, 2, 3)) }
        given(audioEditorEngine.extractWaveformPeaks(anyFile(), eqNonNull(240)))
            .willReturn(WaveformAnalysisResult(durationMs = 120_000L, peaks = listOf(0.2f, 0.8f, 0.5f)))

        val first = audioEditorService.getWaveform(1L, 10L, 240)
        val second = audioEditorService.getWaveform(1L, 10L, 240)

        assertEquals(10L, first.musicFileId)
        assertEquals(120_000L, second.durationMs)
        assertEquals(listOf(0.2f, 0.8f, 0.5f), second.peaks)
        assertEquals("https://r2.example.com/orig.mp3", second.previewUrl)
        verify(storageService, times(1)).getObject("users/1/audio/orig.mp3")
    }

    @Test
    fun `startEditJob rejects when tagSyncStatus is SYNCING`() {
        val user = User(id = 1L, providerId = "p", email = "user@test.com")
        val musicFile = MusicFile(
            id = 10L,
            user = user,
            storageKey = "users/1/audio/orig.mp3",
            fileName = "song.mp3",
            fileSize = 1000L,
            tagSyncStatus = TagSyncStatus.SYNCING
        )
        given(musicFileRepository.findByIdAndUserId(10L, 1L)).willReturn(Optional.of(musicFile))

        val request = AudioEditRequest(startMs = 1000L, endMs = 10000L, saveMode = AudioEditSaveMode.OVERWRITE)

        assertThrows(IllegalStateException::class.java) {
            audioEditorService.startEditJob(1L, 10L, request)
        }
    }

    @Test
    fun `startEditJob rejects when rate limit exceeded`() {
        given(
            rateLimiterService.tryAcquire(
                Mockito.anyString(),
                Mockito.anyLong(),
                anyDuration()
            )
        ).willReturn(false)

        val request = AudioEditRequest(startMs = 0L, endMs = 5000L, gainDb = 3.0)

        assertThrows(RateLimitExceededException::class.java) {
            audioEditorService.startEditJob(1L, 10L, request)
        }
    }

    @Test
    fun `startEditJob OVERWRITE renders synchronously and hands off UPLOADING job to background R2 upload`() {
        val user = User(id = 1L, providerId = "p", email = "user@test.com", storageUsedBytes = 5_000L)
        val musicFile = MusicFile(
            id = 10L,
            user = user,
            storageKey = "users/1/audio/orig.mp3",
            fileName = "song.mp3",
            fileSize = 5_000L,
            title = "My Song",
            durationMs = 60_000L
        )

        given(musicFileRepository.findByIdAndUserId(10L, 1L)).willReturn(Optional.of(musicFile))
        given(storageService.getObject("users/1/audio/orig.mp3"))
            .willReturn(ByteArrayInputStream("orig-audio".toByteArray()))
        given(audioEditorEngine.probeAudio(anyFile()))
            .willReturn(AudioProbeInfo(durationMs = 60_000L, sampleRate = 44100))
        given(
            audioEditorEngine.renderEditedAudio(
                inputFile = anyFile(),
                outputFile = anyFile(),
                extension = eqNonNull("mp3"),
                options = anyOptions(),
                sourceSampleRate = Mockito.eq(44100)
            )
        ).willAnswer { invocation ->
            val outFile = invocation.getArgument<File>(1)
            outFile.writeBytes(ByteArray(3_000))
            RenderedAudioResult(durationMs = 20_000L, fileSize = 3_000L)
        }
        given(userRepository.save(anyUser())).willAnswer { it.getArgument<User>(0) }
        given(musicFileRepository.save(anyMusicFile())).willAnswer { it.getArgument<MusicFile>(0) }
        given(musicFileService.toDto(anyMusicFile())).willAnswer {
            MusicFileDto.from(it.getArgument(0))
        }

        val request = AudioEditRequest(
            startMs = 10_000L,
            endMs = 30_000L,
            gainDb = 3.0,
            saveMode = AudioEditSaveMode.OVERWRITE
        )

        val initialResponse = audioEditorService.startEditJob(1L, 10L, request)
        val statusResponse = audioEditorService.getEditJobStatus(1L, initialResponse.jobId)

        assertEquals(AudioEditJobStatus.UPLOADING, initialResponse.status)
        assertEquals(20_000L, initialResponse.renderedDurationMs)
        assertEquals(3_000L, initialResponse.renderedFileSize)

        assertEquals(AudioEditJobStatus.COMPLETED, statusResponse.status)
        assertEquals(AudioEditSaveMode.OVERWRITE, statusResponse.saveMode)
        assertEquals(-2_000L, statusResponse.storageDeltaBytes)
        assertEquals(3_000L, musicFile.fileSize)
        assertEquals(20_000L, musicFile.durationMs)
        assertEquals(TagSyncStatus.SYNCED, musicFile.tagSyncStatus)
        assertEquals(3_000L, user.storageUsedBytes)
        assertNotEquals("users/1/audio/orig.mp3", musicFile.storageKey)
        assertTrue(musicFile.storageKey.startsWith("users/user@test.com/audio/"))
        verify(storageService).delete("users/1/audio/orig.mp3")
    }

    @Test
    fun `startEditJob COPY creates new track clones artwork and increments user storage`() {
        val user = User(id = 1L, providerId = "p", email = "user@test.com", storageUsedBytes = 5_000L)
        val source = MusicFile(
            id = 10L,
            user = user,
            storageKey = "users/1/audio/orig.mp3",
            fileName = "song.mp3",
            fileSize = 5_000L,
            title = "My Song",
            artist = "Artist",
            artworkStorageKey = "users/1/artwork/art.jpg",
            artworkMimeType = "image/jpeg",
            durationMs = 60_000L
        )

        given(musicFileRepository.findByIdAndUserId(10L, 1L)).willReturn(Optional.of(source))
        given(userRepository.findById(1L)).willReturn(Optional.of(user))
        given(musicFileRepository.sumTotalFileSize()).willReturn(5_000L)
        given(musicFileRepository.sumFileSizeByUserId(1L)).willReturn(5_000L)
        given(storageService.getObject("users/1/audio/orig.mp3"))
            .willReturn(ByteArrayInputStream("orig-audio".toByteArray()))
        given(storageService.getObject("users/1/artwork/art.jpg"))
            .willReturn(ByteArrayInputStream("jpeg-bytes".toByteArray()))
        given(audioEditorEngine.probeAudio(anyFile()))
            .willReturn(AudioProbeInfo(durationMs = 60_000L, sampleRate = 44100))
        given(
            audioEditorEngine.renderEditedAudio(
                inputFile = anyFile(),
                outputFile = anyFile(),
                extension = eqNonNull("mp3"),
                options = anyOptions(),
                sourceSampleRate = Mockito.eq(44100)
            )
        ).willAnswer { invocation ->
            val outFile = invocation.getArgument<File>(1)
            outFile.writeBytes(ByteArray(2_500))
            RenderedAudioResult(durationMs = 15_000L, fileSize = 2_500L)
        }
        given(userRepository.save(anyUser())).willAnswer { it.getArgument<User>(0) }
        given(musicFileRepository.save(anyMusicFile())).willAnswer { it.getArgument<MusicFile>(0) }
        given(musicFileService.toDto(anyMusicFile())).willAnswer {
            MusicFileDto.from(it.getArgument(0))
        }

        val request = AudioEditRequest(
            startMs = 0L,
            endMs = 15_000L,
            gainDb = 2.0,
            fadeInMs = 500L,
            saveMode = AudioEditSaveMode.COPY,
            copyTitle = "My Song Highlight"
        )

        val jobResponse = audioEditorService.startEditJob(1L, 10L, request)
        val statusResponse = audioEditorService.getEditJobStatus(1L, jobResponse.jobId)

        assertEquals(AudioEditJobStatus.UPLOADING, jobResponse.status)
        assertEquals(AudioEditJobStatus.COMPLETED, statusResponse.status)
        assertEquals(AudioEditSaveMode.COPY, statusResponse.saveMode)
        assertEquals(2_500L, statusResponse.storageDeltaBytes)
        assertEquals("My Song Highlight", statusResponse.musicFile?.title)
        assertEquals(15_000L, statusResponse.musicFile?.durationMs)
        assertEquals(2_500L, statusResponse.musicFile?.fileSize)
        assertEquals(true, statusResponse.musicFile?.hasArtwork)
        assertEquals(7_500L, user.storageUsedBytes)
        verify(storageService, never()).delete("users/1/audio/orig.mp3")
    }

    @Test
    fun `startEditJob OVERWRITE R2 upload failure restores tagSyncStatus to SYNCED and marks FAILED job`() {
        val user = User(id = 1L, providerId = "p", email = "user@test.com")
        val musicFile = MusicFile(
            id = 10L,
            user = user,
            storageKey = "users/1/audio/orig.mp3",
            fileName = "song.mp3",
            fileSize = 5_000L,
            durationMs = 60_000L,
            tagSyncStatus = TagSyncStatus.SYNCED
        )

        given(musicFileRepository.findByIdAndUserId(10L, 1L)).willReturn(Optional.of(musicFile))
        given(musicFileRepository.save(anyMusicFile())).willAnswer { it.getArgument<MusicFile>(0) }
        given(storageService.getObject("users/1/audio/orig.mp3"))
            .willReturn(ByteArrayInputStream("orig-audio".toByteArray()))
        given(audioEditorEngine.probeAudio(anyFile()))
            .willReturn(AudioProbeInfo(durationMs = 60_000L, sampleRate = 44100))
        given(
            audioEditorEngine.renderEditedAudio(
                inputFile = anyFile(),
                outputFile = anyFile(),
                extension = eqNonNull("mp3"),
                options = anyOptions(),
                sourceSampleRate = Mockito.eq(44100)
            )
        ).willAnswer { invocation ->
            val outFile = invocation.getArgument<File>(1)
            outFile.writeBytes(ByteArray(3_000))
            RenderedAudioResult(durationMs = 30_000L, fileSize = 3_000L)
        }
        given(
            storageService.upload(
                Mockito.anyString(),
                anyInputStream(),
                Mockito.anyLong(),
                Mockito.anyString()
            )
        ).willThrow(RuntimeException("R2 upload error"))

        val request = AudioEditRequest(
            startMs = 0L,
            endMs = 30_000L,
            saveMode = AudioEditSaveMode.OVERWRITE
        )

        val jobResponse = audioEditorService.startEditJob(1L, 10L, request)
        val statusResponse = audioEditorService.getEditJobStatus(1L, jobResponse.jobId)

        assertEquals(AudioEditJobStatus.FAILED, statusResponse.status)
        assertEquals(TagSyncStatus.SYNCED, musicFile.tagSyncStatus)
    }

    @Test
    fun `validateAgainstSourceDuration rejects overwrite when nothing changed`() {
        val request = AudioEditRequest(
            startMs = 0L,
            endMs = 60_000L,
            gainDb = 0.0,
            fadeInMs = 0L,
            fadeOutMs = 0L,
            saveMode = AudioEditSaveMode.OVERWRITE
        )

        assertThrows(IllegalArgumentException::class.java) {
            audioEditorService.validateAgainstSourceDuration(request, 60_000L)
        }
    }

    @Test
    fun `getPreviewUrl returns presigned url without downloading audio or incrementing playCount`() {
        val user = User(id = 1L, providerId = "p", email = "user@test.com")
        val musicFile = MusicFile(
            id = 10L,
            user = user,
            storageKey = "users/1/audio/orig.mp3",
            fileName = "song.mp3",
            fileSize = 1000L,
            durationMs = 120_000L,
            playCount = 3
        )

        given(musicFileRepository.findByIdAndUserId(10L, 1L)).willReturn(Optional.of(musicFile))
        given(storageService.generatePresignedGetUrl("users/1/audio/orig.mp3"))
            .willReturn("https://r2.example.com/orig.mp3")

        val preview = audioEditorService.getPreviewUrl(1L, 10L)

        assertEquals(10L, preview.musicFileId)
        assertEquals(120_000L, preview.durationMs)
        assertEquals("https://r2.example.com/orig.mp3", preview.previewUrl)
        assertEquals(3, musicFile.playCount)
        verify(storageService, never()).getObject("users/1/audio/orig.mp3")
    }

    @Test
    fun `getPreviewUrl rejects when presigned rate limit exceeded`() {
        given(
            rateLimiterService.tryAcquire(
                Mockito.anyString(),
                Mockito.anyLong(),
                anyDuration()
            )
        ).willReturn(false)

        assertThrows(RateLimitExceededException::class.java) {
            audioEditorService.getPreviewUrl(1L, 10L)
        }
    }
}
