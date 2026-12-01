package com.musichub.backend.domain.playlist

import com.musichub.backend.global.security.UserPrincipal
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.BDDMockito.given
import org.mockito.BDDMockito.then
import org.mockito.Mockito.mock
import org.springframework.http.HttpStatus
import java.time.Instant

class PlaylistControllerTest {

    private lateinit var playlistService: PlaylistService
    private lateinit var playlistController: PlaylistController
    private val principal = UserPrincipal(id = 1L, email = "user@example.com")

    @BeforeEach
    fun setUp() {
        playlistService = mock(PlaylistService::class.java)
        playlistController = PlaylistController(playlistService)
    }

    @Test
    fun `createPlaylist returns 201 Created with summary`() {
        val now = Instant.now()
        val summary = PlaylistSummaryDto(
            id = 10L,
            name = "My Mix",
            description = "Desc",
            trackCount = 0,
            totalDurationMs = 0L,
            coverArtworkUrls = emptyList(),
            createdAt = now,
            updatedAt = now
        )
        val request = CreatePlaylistRequest(name = "My Mix", description = "Desc")
        given(playlistService.createPlaylist(1L, "My Mix", "Desc", emptyList())).willReturn(summary)

        val response = playlistController.createPlaylist(principal, request)

        assertEquals(HttpStatus.CREATED, response.statusCode)
        assertEquals(10L, response.body?.id)
        assertEquals("My Mix", response.body?.name)
    }

    @Test
    fun `addTracks delegates to playlistService and returns 200`() {
        val request = AddPlaylistTracksRequest(musicFileIds = listOf(1L, 1L, 2L))
        given(playlistService.addTracks(1L, 10L, listOf(1L, 1L, 2L)))
            .willReturn(AddPlaylistTracksResponse(addedCount = 3, totalTrackCount = 5))

        val response = playlistController.addTracks(principal, 10L, request)

        assertEquals(HttpStatus.OK, response.statusCode)
        assertEquals(3, response.body?.addedCount)
        assertEquals(5, response.body?.totalTrackCount)
    }

    @Test
    fun `removeTrack delegates to playlistService and returns 204`() {
        val response = playlistController.removeTrack(principal, 10L, 99L)

        assertEquals(HttpStatus.NO_CONTENT, response.statusCode)
        then(playlistService).should().removeTrack(1L, 10L, 99L)
    }
}
