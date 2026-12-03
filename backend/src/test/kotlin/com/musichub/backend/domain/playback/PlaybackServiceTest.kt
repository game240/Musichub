package com.musichub.backend.domain.playback

import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.domain.user.User
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.ArgumentCaptor
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.ArgumentMatchers.eq
import org.mockito.BDDMockito.given
import org.mockito.Mockito.*
import java.time.Instant
import java.util.Optional

class PlaybackServiceTest {

    private lateinit var playbackStateRepository: PlaybackStateRepository
    private lateinit var musicFileRepository: MusicFileRepository
    private lateinit var storageService: StorageService

    private lateinit var playbackService: PlaybackService

    private fun anyInstant(): Instant {
        any(Instant::class.java)
        return Instant.EPOCH
    }

    @BeforeEach
    fun setUp() {
        playbackStateRepository = mock(PlaybackStateRepository::class.java)
        musicFileRepository = mock(MusicFileRepository::class.java)
        storageService = mock(StorageService::class.java)

        playbackService = PlaybackService(
            playbackStateRepository = playbackStateRepository,
            musicFileRepository = musicFileRepository,
            storageService = storageService
        )
    }

    @Test
    fun `getPlaybackState returns default state when neither cache nor DB has state`() {
        given(playbackStateRepository.findById(1L)).willReturn(Optional.empty())

        val result = playbackService.getPlaybackState(1L)

        assertNull(result.currentTrack)
        assertTrue(result.queue.isEmpty())
        assertTrue(result.shuffledQueue.isEmpty())
        assertEquals(0, result.queueIndex)
        assertFalse(result.isShuffle)
        assertEquals("OFF", result.repeatMode)
        assertEquals(0, result.currentPositionMs)
    }

    @Test
    fun `getPlaybackState reads directly from Caffeine cache on second call without hitting DB`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val track1 = MusicFile(id = 10L, user = user, storageKey = "k1", fileName = "song1.mp3", fileSize = 1000L, title = "Song 1")
        val dbState = PlaybackState(
            userId = 1L,
            currentTrackId = 10L,
            queueTrackIds = listOf(10L),
            shuffledTrackIds = listOf(10L),
            queueIndex = 0,
            isShuffle = false,
            repeatMode = "ALL",
            currentPositionMs = 5000L,
            updatedAt = Instant.now()
        )
        given(playbackStateRepository.findById(1L)).willReturn(Optional.of(dbState))
        given(
            musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = setOf(10L),
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track1))

        val first = playbackService.getPlaybackState(1L)
        assertEquals(5000L, first.currentPositionMs)

        // Second call should hit Caffeine cache and not query playbackStateRepository again
        val second = playbackService.getPlaybackState(1L)
        assertNotNull(second.currentTrack)
        assertEquals(10L, second.currentTrack?.id)
        assertEquals(1, second.queue.size)
        assertEquals(5000L, second.currentPositionMs)
        verify(playbackStateRepository, times(1)).findById(1L)
    }

    @Test
    fun `getPlaybackState falls back to DB on cold start and filters deleted tracks`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val track1 = MusicFile(id = 10L, user = user, storageKey = "k1", fileName = "song1.mp3", fileSize = 1000L, title = "Song 1")
        val track2 = MusicFile(id = 20L, user = user, storageKey = "k2", fileName = "song2.mp3", fileSize = 2000L, title = "Song 2")

        val dbState = PlaybackState(
            userId = 1L,
            currentTrackId = 10L,
            queueTrackIds = listOf(10L, 999L, 20L),
            shuffledTrackIds = listOf(20L, 10L),
            queueIndex = 0,
            isShuffle = true,
            repeatMode = "ALL",
            currentPositionMs = 12000L,
            updatedAt = Instant.now()
        )

        given(playbackStateRepository.findById(1L)).willReturn(Optional.of(dbState))
        given(
            musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = setOf(10L, 999L, 20L),
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track1, track2))

        val result = playbackService.getPlaybackState(1L)

        assertNotNull(result.currentTrack)
        assertEquals(10L, result.currentTrack?.id)
        assertEquals(2, result.queue.size)
        assertEquals(10L, result.queue[0].id)
        assertEquals(20L, result.queue[1].id)
        assertTrue(result.isShuffle)
        assertEquals("ALL", result.repeatMode)
        assertEquals(12000L, result.currentPositionMs)
    }

    @Test
    fun `updatePlaybackState writes to DB immediately when structural changes occur`() {
        val existingDbState = PlaybackState(
            userId = 1L,
            currentTrackId = 10L,
            queueTrackIds = listOf(10L, 20L),
            shuffledTrackIds = listOf(20L, 10L),
            queueIndex = 0,
            isShuffle = false,
            repeatMode = "OFF",
            currentPositionMs = 3000L
        )
        given(playbackStateRepository.findById(1L)).willReturn(Optional.of(existingDbState))
        given(playbackStateRepository.save(any(PlaybackState::class.java))).willAnswer { it.arguments[0] as PlaybackState }

        val request = UpdatePlaybackStateRequest(
            currentTrackId = 20L,
            queueTrackIds = listOf(10L, 20L),
            shuffledTrackIds = listOf(20L, 10L),
            queueIndex = 1,
            isShuffle = false,
            repeatMode = "OFF",
            currentPositionMs = 0L
        )

        val result = playbackService.updatePlaybackState(1L, request)

        assertEquals(20L, result.currentTrackId)
        assertEquals(1, result.queueIndex)

        val captor = ArgumentCaptor.forClass(PlaybackState::class.java)
        verify(playbackStateRepository).save(captor.capture())
        assertEquals(20L, captor.value.currentTrackId)
        assertEquals(1, captor.value.queueIndex)
    }

    @Test
    fun `updatePlaybackState buffers in memory and flushes position via scheduled batch when only currentPositionMs changes`() {
        val existingDbState = PlaybackState(
            userId = 1L,
            currentTrackId = 10L,
            queueTrackIds = listOf(10L, 20L),
            shuffledTrackIds = listOf(20L, 10L),
            queueIndex = 0,
            isShuffle = true,
            repeatMode = "ALL",
            currentPositionMs = 5000L
        )
        given(playbackStateRepository.findById(1L)).willReturn(Optional.of(existingDbState))
        given(playbackStateRepository.updatePosition(eq(1L), eq(7500L), anyInstant())).willReturn(1)

        // Warm cache from DB first
        playbackService.getPlaybackState(1L)

        val request = UpdatePlaybackStateRequest(
            currentTrackId = 10L,
            queueTrackIds = listOf(10L, 20L),
            shuffledTrackIds = listOf(20L, 10L),
            queueIndex = 0,
            isShuffle = true,
            repeatMode = "ALL",
            currentPositionMs = 7500L
        )

        val result = playbackService.updatePlaybackState(1L, request)
        assertEquals(7500L, result.currentPositionMs)

        // No immediate DB write on request thread
        verify(playbackStateRepository, never()).save(any())
        verify(playbackStateRepository, never()).updatePosition(anyLong(), anyLong(), anyInstant())

        // Scheduled flush persists dirty position via partial update
        playbackService.flushDirtyPositions()
        verify(playbackStateRepository, times(1)).updatePosition(eq(1L), eq(7500L), anyInstant())
        verify(playbackStateRepository, never()).save(any())

        // Subsequent flush does nothing since buffer is clean
        playbackService.flushDirtyPositions()
        verify(playbackStateRepository, times(1)).updatePosition(anyLong(), anyLong(), anyInstant())
    }

    @Test
    fun `flushDirtyPositions retries on next cycle when DB update fails`() {
        val existingDbState = PlaybackState(
            userId = 1L,
            currentTrackId = 10L,
            queueTrackIds = listOf(10L),
            shuffledTrackIds = listOf(10L),
            queueIndex = 0,
            isShuffle = false,
            repeatMode = "OFF",
            currentPositionMs = 1000L
        )
        given(playbackStateRepository.findById(1L)).willReturn(Optional.of(existingDbState))
        playbackService.getPlaybackState(1L)

        playbackService.updatePlaybackState(
            1L,
            UpdatePlaybackStateRequest(
                currentTrackId = 10L,
                queueTrackIds = listOf(10L),
                shuffledTrackIds = listOf(10L),
                queueIndex = 0,
                isShuffle = false,
                repeatMode = "OFF",
                currentPositionMs = 9500L
            )
        )

        given(playbackStateRepository.updatePosition(eq(1L), eq(9500L), anyInstant()))
            .willThrow(RuntimeException("Temporary DB glitch"))
            .willReturn(1)

        playbackService.flushDirtyPositions()
        playbackService.flushOnShutdown()

        verify(playbackStateRepository, times(2)).updatePosition(eq(1L), eq(9500L), anyInstant())
    }

    @Test
    fun `updatePlaybackState preserves duplicate track ids in request`() {
        given(playbackStateRepository.findById(1L)).willReturn(Optional.empty())
        given(playbackStateRepository.save(any(PlaybackState::class.java))).willAnswer { it.arguments[0] as PlaybackState }

        val request = UpdatePlaybackStateRequest(
            currentTrackId = 10L,
            queueTrackIds = listOf(10L, 20L, 10L, 30L, 20L),
            shuffledTrackIds = listOf(30L, 10L, 30L),
            queueIndex = 0,
            isShuffle = true,
            repeatMode = "ALL",
            currentPositionMs = 0L
        )

        val result = playbackService.updatePlaybackState(1L, request)

        assertEquals(listOf(10L, 20L, 10L, 30L, 20L), result.queueTrackIds)
        assertEquals(listOf(30L, 10L, 30L), result.shuffledTrackIds)
        verify(playbackStateRepository).save(any(PlaybackState::class.java))
    }

    @Test
    fun `getPlaybackState preserves duplicate track ids stored in session`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val track1 = MusicFile(id = 10L, user = user, storageKey = "k1", fileName = "song1.mp3", fileSize = 1000L, title = "Song 1")
        val track2 = MusicFile(id = 20L, user = user, storageKey = "k2", fileName = "song2.mp3", fileSize = 2000L, title = "Song 2")

        val dbState = PlaybackState(
            userId = 1L,
            currentTrackId = 10L,
            queueTrackIds = listOf(10L, 20L, 10L),
            shuffledTrackIds = listOf(20L, 20L, 10L),
            queueIndex = 0,
            isShuffle = true,
            repeatMode = "ALL",
            currentPositionMs = 5000L
        )
        given(playbackStateRepository.findById(1L)).willReturn(Optional.of(dbState))
        given(
            musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = setOf(10L, 20L),
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track1, track2))

        val result = playbackService.getPlaybackState(1L)

        assertEquals(3, result.queue.size)
        assertEquals(10L, result.queue[0].id)
        assertEquals(20L, result.queue[1].id)
        assertEquals(10L, result.queue[2].id)
        assertEquals(3, result.shuffledQueue.size)
        assertEquals(20L, result.shuffledQueue[0].id)
        assertEquals(20L, result.shuffledQueue[1].id)
        assertEquals(10L, result.shuffledQueue[2].id)
    }
}
