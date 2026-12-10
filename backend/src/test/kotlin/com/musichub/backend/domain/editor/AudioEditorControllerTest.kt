package com.musichub.backend.domain.editor

import com.musichub.backend.domain.music.MusicFileDto
import com.musichub.backend.global.security.UserPrincipal
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock
import org.springframework.http.HttpStatus
import java.time.Instant

class AudioEditorControllerTest {

    private lateinit var audioEditorService: AudioEditorService
    private lateinit var audioEditorController: AudioEditorController
    private val principal = UserPrincipal(id = 1L, email = "user@example.com")

    @BeforeEach
    fun setUp() {
        audioEditorService = mock(AudioEditorService::class.java)
        audioEditorController = AudioEditorController(audioEditorService)
    }

    @Test
    fun `getPreview delegates to service and returns 200 OK`() {
        val preview = AudioPreviewResponse(
            musicFileId = 42L,
            durationMs = 120_000L,
            previewUrl = "https://r2.example.com/42.mp3"
        )
        given(audioEditorService.getPreviewUrl(1L, 42L)).willReturn(preview)

        val response = audioEditorController.getPreview(principal, 42L)

        assertEquals(HttpStatus.OK, response.statusCode)
        assertEquals(42L, response.body?.musicFileId)
        assertEquals(120_000L, response.body?.durationMs)
        assertEquals("https://r2.example.com/42.mp3", response.body?.previewUrl)
    }

    @Test
    fun `getWaveform delegates to service and returns 200 OK`() {
        val waveform = WaveformResponse(
            musicFileId = 42L,
            durationMs = 120_000L,
            sampleCount = 3,
            peaks = listOf(0.1f, 0.9f, 0.3f),
            previewUrl = "https://r2.example.com/42.mp3"
        )
        given(audioEditorService.getWaveform(1L, 42L, 240)).willReturn(waveform)

        val response = audioEditorController.getWaveform(principal, 42L, 240)

        assertEquals(HttpStatus.OK, response.statusCode)
        assertEquals(42L, response.body?.musicFileId)
        assertEquals(3, response.body?.sampleCount)
    }

    @Test
    fun `editAudio delegates to startEditJob and returns 202 Accepted`() {
        val request = AudioEditRequest(
            startMs = 5_000L,
            endMs = 25_000L,
            gainDb = 2.0,
            fadeInMs = 1_000L,
            fadeOutMs = 1_500L,
            saveMode = AudioEditSaveMode.COPY,
            copyTitle = "Edited Track"
        )
        val jobResponse = AudioEditJobResponse(
            jobId = "job-123",
            musicFileId = 42L,
            saveMode = AudioEditSaveMode.COPY,
            status = AudioEditJobStatus.UPLOADING,
            renderedDurationMs = 20_000L,
            renderedFileSize = 2048L
        )
        given(audioEditorService.startEditJob(1L, 42L, request)).willReturn(jobResponse)

        val response = audioEditorController.editAudio(principal, 42L, request)

        assertEquals(HttpStatus.ACCEPTED, response.statusCode)
        assertEquals("job-123", response.body?.jobId)
        assertEquals(AudioEditJobStatus.UPLOADING, response.body?.status)
        assertEquals(20_000L, response.body?.renderedDurationMs)
    }

    @Test
    fun `getEditJobStatus delegates to service and returns 200 OK`() {
        val dto = MusicFileDto(
            id = 99L,
            fileName = "song (편집본).mp3",
            title = "Edited Track",
            artist = "Artist",
            album = null,
            year = null,
            genre = null,
            trackNumber = null,
            durationMs = 20_000L,
            fileSize = 2048L,
            hasArtwork = false,
            artworkUrl = null,
            lyrics = null,
            playCount = 0,
            lastPlayedAt = null,
            tagSyncStatus = "SYNCED",
            createdAt = Instant.now()
        )
        val statusResponse = AudioEditJobResponse(
            jobId = "job-123",
            musicFileId = 42L,
            saveMode = AudioEditSaveMode.COPY,
            status = AudioEditJobStatus.COMPLETED,
            musicFile = dto,
            storageDeltaBytes = 2048L
        )
        given(audioEditorService.getEditJobStatus(1L, "job-123")).willReturn(statusResponse)

        val response = audioEditorController.getEditJobStatus(principal, "job-123")

        assertEquals(HttpStatus.OK, response.statusCode)
        assertEquals(AudioEditJobStatus.COMPLETED, response.body?.status)
        assertEquals(99L, response.body?.musicFile?.id)
    }
}
