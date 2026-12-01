package com.musichub.backend.domain.playback

import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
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
import org.mockito.ArgumentMatchers.eq
import org.mockito.BDDMockito.given
import org.mockito.Mockito.*
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.data.redis.core.ValueOperations
import java.time.Duration
import java.time.Instant
import java.util.Optional

class PlaybackServiceTest {

    private lateinit var playbackStateRepository: PlaybackStateRepository
    private lateinit var musicFileRepository: MusicFileRepository
    private lateinit var storageService: StorageService
    private lateinit var stringRedisTemplate: StringRedisTemplate
    @Suppress("UNCHECKED_CAST")
    private lateinit var valueOps: ValueOperations<String, String>
    private val objectMapper: ObjectMapper = jacksonObjectMapper()

    private lateinit var playbackService: PlaybackService

    @BeforeEach
    @Suppress("UNCHECKED_CAST")
    fun setUp() {
        playbackStateRepository = mock(PlaybackStateRepository::class.java)
        musicFileRepository = mock(MusicFileRepository::class.java)
        storageService = mock(StorageService::class.java)
        stringRedisTemplate = mock(StringRedisTemplate::class.java)
        valueOps = mock(ValueOperations::class.java) as ValueOperations<String, String>
        given(stringRedisTemplate.opsForValue()).willReturn(valueOps)

        playbackService = PlaybackService(
            playbackStateRepository = playbackStateRepository,
            musicFileRepository = musicFileRepository,
            storageService = storageService,
            stringRedisTemplate = stringRedisTemplate,
            objectMapper = objectMapper
        )
    }

    @Test
    fun `getPlaybackState returns default state when neither Redis nor DB has state`() {
        given(valueOps.get("player:state:1")).willReturn(null)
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
    fun `getPlaybackState reads directly from Redis when cached`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val track1 = MusicFile(id = 10L, user = user, storageKey = "k1", fileName = "song1.mp3", fileSize = 1000L, title = "Song 1")
        val cachedSession = PlaybackSessionData(
            currentTrackId = 10L,
            queueTrackIds = listOf(10L),
            shuffledTrackIds = listOf(10L),
            queueIndex = 0,
            isShuffle = false,
            repeatMode = "ALL",
            currentPositionMs = 5000L
        )
        val json = objectMapper.writeValueAsString(cachedSession)
        given(valueOps.get("player:state:1")).willReturn(json)
        given(
            musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = setOf(10L),
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track1))

        val result = playbackService.getPlaybackState(1L)

        assertNotNull(result.currentTrack)
        assertEquals(10L, result.currentTrack?.id)
        assertEquals(1, result.queue.size)
        assertEquals(5000L, result.currentPositionMs)
        // Verify DB was NOT consulted since Redis hit
        verify(playbackStateRepository, never()).findById(any())
    }

    @Test
    fun `getPlaybackState falls back to DB and restores queue after 30 days Redis expiration`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val track1 = MusicFile(id = 10L, user = user, storageKey = "k1", fileName = "song1.mp3", fileSize = 1000L, title = "Song 1")
        val track2 = MusicFile(id = 20L, user = user, storageKey = "k2", fileName = "song2.mp3", fileSize = 2000L, title = "Song 2")

        val dbState = PlaybackState(
            userId = 1L,
            currentTrackId = 10L,
            queueTrackIds = listOf(10L, 999L, 20L), // 999L deleted
            shuffledTrackIds = listOf(20L, 10L),
            queueIndex = 0,
            isShuffle = true,
            repeatMode = "ALL",
            currentPositionMs = 12000L,
            updatedAt = Instant.now()
        )

        given(valueOps.get("player:state:1")).willReturn(null) // Redis expired
        given(playbackStateRepository.findById(1L)).willReturn(Optional.of(dbState))
        given(
            musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = setOf(10L, 999L, 20L),
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track1, track2))

        val result = playbackService.getPlaybackState(1L)

        // Queue, track, shuffle, and repeat are successfully restored from DB
        assertNotNull(result.currentTrack)
        assertEquals(10L, result.currentTrack?.id)
        assertEquals(2, result.queue.size)
        assertEquals(10L, result.queue[0].id)
        assertEquals(20L, result.queue[1].id)
        assertTrue(result.isShuffle)
        assertEquals("ALL", result.repeatMode)

        // Verify Redis is warmed up with 30-day TTL
        verify(valueOps).set(eq("player:state:1"), any(String::class.java), eq(Duration.ofDays(30)))
    }

    @Test
    fun `updatePlaybackState writes to both Redis and DB when structural changes occur`() {
        // Initial state in Redis: listening to track 10
        val existingSession = PlaybackSessionData(
            currentTrackId = 10L,
            queueTrackIds = listOf(10L, 20L),
            shuffledTrackIds = listOf(20L, 10L),
            queueIndex = 0,
            isShuffle = false,
            repeatMode = "OFF",
            currentPositionMs = 3000L
        )
        given(valueOps.get("player:state:1")).willReturn(objectMapper.writeValueAsString(existingSession))
        given(playbackStateRepository.findById(1L)).willReturn(Optional.empty())
        given(playbackStateRepository.save(any(PlaybackState::class.java))).willAnswer { it.arguments[0] as PlaybackState }

        // User changes track to 20L (structural change!)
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

        // Verify Redis was updated
        verify(valueOps).set(eq("player:state:1"), any(String::class.java), eq(Duration.ofDays(30)))

        // Verify DB was persisted for structural change
        val captor = ArgumentCaptor.forClass(PlaybackState::class.java)
        verify(playbackStateRepository).save(captor.capture())
        val saved = captor.value
        assertEquals(20L, saved.currentTrackId)
        assertEquals(1, saved.queueIndex)
    }

    @Test
    fun `updatePlaybackState writes ONLY to Redis and skips DB when only currentPositionMs changes`() {
        // Current state in Redis: listening to track 10 at 5000ms
        val existingSession = PlaybackSessionData(
            currentTrackId = 10L,
            queueTrackIds = listOf(10L, 20L),
            shuffledTrackIds = listOf(20L, 10L),
            queueIndex = 0,
            isShuffle = true,
            repeatMode = "ALL",
            currentPositionMs = 5000L
        )
        given(valueOps.get("player:state:1")).willReturn(objectMapper.writeValueAsString(existingSession))

        // 2.5s later heartbeat: ONLY currentPositionMs advanced to 7500ms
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

        // Verify Redis was updated with new position
        val captor = ArgumentCaptor.forClass(String::class.java)
        verify(valueOps).set(eq("player:state:1"), captor.capture(), eq(Duration.ofDays(30)))
        val savedSession = objectMapper.readValue(captor.value, PlaybackSessionData::class.java)
        assertEquals(7500L, savedSession.currentPositionMs)

        // Verify DB save was NEVER called! (0 DB write overhead)
        verify(playbackStateRepository, never()).save(any())
    }

    @Test
    fun `updatePlaybackState preserves duplicate track ids in request`() {
        given(valueOps.get("player:state:1")).willReturn(null)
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

        val captor = ArgumentCaptor.forClass(String::class.java)
        verify(valueOps).set(eq("player:state:1"), captor.capture(), eq(Duration.ofDays(30)))
        val savedSession = objectMapper.readValue(captor.value, PlaybackSessionData::class.java)
        assertEquals(listOf(10L, 20L, 10L, 30L, 20L), savedSession.queueTrackIds)
        assertEquals(listOf(30L, 10L, 30L), savedSession.shuffledTrackIds)
    }

    @Test
    fun `getPlaybackState preserves duplicate track ids stored in session`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val track1 = MusicFile(id = 10L, user = user, storageKey = "k1", fileName = "song1.mp3", fileSize = 1000L, title = "Song 1")
        val track2 = MusicFile(id = 20L, user = user, storageKey = "k2", fileName = "song2.mp3", fileSize = 2000L, title = "Song 2")

        val cachedSession = PlaybackSessionData(
            currentTrackId = 10L,
            queueTrackIds = listOf(10L, 20L, 10L),
            shuffledTrackIds = listOf(20L, 20L, 10L),
            queueIndex = 0,
            isShuffle = true,
            repeatMode = "ALL",
            currentPositionMs = 5000L
        )
        val json = objectMapper.writeValueAsString(cachedSession)
        given(valueOps.get("player:state:1")).willReturn(json)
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
