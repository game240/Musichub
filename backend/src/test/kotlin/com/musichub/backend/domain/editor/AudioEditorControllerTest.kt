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
    fun `editAudio delegates to service and returns 200 OK`() {
        val request = AudioEditRequest(
            startMs = 5_000L,
            endMs = 25_000L,
            gainDb = 2.0,
            normalize = true,
            fadeInMs = 1_000L,
            fadeOutMs = 1_500L,
            saveMode = AudioEditSaveMode.COPY,
            copyTitle = "Edited Track"
        )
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
        val serviceResponse = AudioEditResponse(
            musicFile = dto,
            saveMode = AudioEditSaveMode.COPY,
            storageDeltaBytes = 2048L
        )
        given(audioEditorService.editAudio(1L, 42L, request)).willReturn(serviceResponse)

        val response = audioEditorController.editAudio(principal, 42L, request)

        assertEquals(HttpStatus.OK, response.statusCode)
        assertEquals(99L, response.body?.musicFile?.id)
        assertEquals(AudioEditSaveMode.COPY, response.body?.saveMode)
        assertEquals(2048L, response.body?.storageDeltaBytes)
    }
}
