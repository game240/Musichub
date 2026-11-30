package com.musichub.backend.domain.music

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
import org.springframework.data.redis.core.ZSetOperations
import java.time.Instant
import java.util.Optional

class RecentlyPlayedServiceTest {

    private lateinit var stringRedisTemplate: StringRedisTemplate
    @Suppress("UNCHECKED_CAST")
    private lateinit var zSetOps: ZSetOperations<String, String>
    private lateinit var musicFileRepository: MusicFileRepository
    private lateinit var storageService: StorageService

    private lateinit var recentlyPlayedService: RecentlyPlayedService

    @BeforeEach
    @Suppress("UNCHECKED_CAST")
    fun setUp() {
        stringRedisTemplate = mock(StringRedisTemplate::class.java)
        zSetOps = mock(ZSetOperations::class.java) as ZSetOperations<String, String>
        given(stringRedisTemplate.opsForZSet()).willReturn(zSetOps)
        musicFileRepository = mock(MusicFileRepository::class.java)
        storageService = mock(StorageService::class.java)

        recentlyPlayedService = RecentlyPlayedService(
            stringRedisTemplate = stringRedisTemplate,
            musicFileRepository = musicFileRepository,
            storageService = storageService
        )
    }

    @Test
    fun `recordPlay adds track to Redis ZSet and updates DB playCount and lastPlayedAt`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val track = MusicFile(
            id = 100L,
            user = user,
            storageKey = "k100",
            fileName = "song100.mp3",
            fileSize = 1000L,
            title = "Song 100",
            playCount = 3
        )
        given(musicFileRepository.findByIdAndUserId(100L, 1L)).willReturn(Optional.of(track))
        given(musicFileRepository.save(any(MusicFile::class.java))).willAnswer { it.arguments[0] }
        given(zSetOps.zCard("user:recent:tracks:1")).willReturn(5L)

        recentlyPlayedService.recordPlay(1L, 100L)

        // Verify Redis ZADD called
        verify(zSetOps).add(eq("user:recent:tracks:1"), eq("100"), anyDouble())

        // Verify DB saved with incremented playCount and updated lastPlayedAt
        val captor = ArgumentCaptor.forClass(MusicFile::class.java)
        verify(musicFileRepository).save(captor.capture())
        assertEquals(4, captor.value.playCount)
        assertNotNull(captor.value.lastPlayedAt)
    }

    @Test
    fun `recordPlay trims Redis ZSet to max 30 items when exceeding limit`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val track = MusicFile(id = 101L, user = user, storageKey = "k101", fileName = "song101.mp3", fileSize = 1000L)
        given(musicFileRepository.findByIdAndUserId(101L, 1L)).willReturn(Optional.of(track))
        given(musicFileRepository.save(any(MusicFile::class.java))).willAnswer { it.arguments[0] }
        given(zSetOps.zCard("user:recent:tracks:1")).willReturn(35L)

        recentlyPlayedService.recordPlay(1L, 101L)

        // Should remove rank 0 to (35 - 30 - 1) = 4
        verify(zSetOps).removeRange("user:recent:tracks:1", 0L, 4L)
    }

    @Test
    fun `getRecentlyPlayed returns tracks in reverse chronological order from Redis when cached`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val track1 = MusicFile(id = 10L, user = user, storageKey = "k1", fileName = "song1.mp3", fileSize = 1000L, title = "Song 1")
        val track2 = MusicFile(id = 20L, user = user, storageKey = "k2", fileName = "song2.mp3", fileSize = 2000L, title = "Song 2")

        // Track 20 was played more recently than Track 10
        val redisMembers = linkedSetOf("20", "10")
        given(zSetOps.reverseRange("user:recent:tracks:1", 0L, 19L)).willReturn(redisMembers)
        given(
            musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = listOf(20L, 10L),
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track1, track2))

        val result = recentlyPlayedService.getRecentlyPlayed(1L, 20)

        assertEquals(2, result.size)
        assertEquals(20L, result[0].id) // Track 20 first
        assertEquals(10L, result[1].id) // Track 10 second

        // DB fallback query should NEVER be called
        verify(musicFileRepository, never()).findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(anyLong(), any())
    }

    @Test
    fun `getRecentlyPlayed falls back to DB and warms up Redis when Redis is empty`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val track1 = MusicFile(
            id = 50L,
            user = user,
            storageKey = "k50",
            fileName = "song50.mp3",
            fileSize = 1000L,
            title = "Song 50",
            lastPlayedAt = Instant.ofEpochMilli(1000000L)
        )
        val track2 = MusicFile(
            id = 60L,
            user = user,
            storageKey = "k60",
            fileName = "song60.mp3",
            fileSize = 2000L,
            title = "Song 60",
            lastPlayedAt = Instant.ofEpochMilli(2000000L)
        )

        given(zSetOps.reverseRange("user:recent:tracks:1", 0L, 19L)).willReturn(emptySet())
        given(
            musicFileRepository.findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track2, track1))

        val result = recentlyPlayedService.getRecentlyPlayed(1L, 20)

        assertEquals(2, result.size)
        assertEquals(60L, result[0].id)
        assertEquals(50L, result[1].id)

        // Verify Redis warm-up was performed
        verify(zSetOps).add("user:recent:tracks:1", "60", 2000000.0)
        verify(zSetOps).add("user:recent:tracks:1", "50", 1000000.0)
    }

    @Test
    fun `getRecentlyPlayed returns empty list when neither Redis nor DB has played tracks`() {
        given(zSetOps.reverseRange("user:recent:tracks:1", 0L, 19L)).willReturn(emptySet())
        given(
            musicFileRepository.findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(emptyList())

        val result = recentlyPlayedService.getRecentlyPlayed(1L, 20)

        assertTrue(result.isEmpty())
    }
}
