package com.musichub.backend.domain.music

import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.domain.user.User
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.ArgumentCaptor
import org.mockito.ArgumentMatchers.any
import org.mockito.BDDMockito.given
import org.mockito.Mockito.*
import java.time.Instant
import java.util.Optional

class RecentlyPlayedServiceTest {

    private lateinit var musicFileRepository: MusicFileRepository
    private lateinit var storageService: StorageService

    private lateinit var recentlyPlayedService: RecentlyPlayedService

    @BeforeEach
    fun setUp() {
        musicFileRepository = mock(MusicFileRepository::class.java)
        storageService = mock(StorageService::class.java)

        recentlyPlayedService = RecentlyPlayedService(
            musicFileRepository = musicFileRepository,
            storageService = storageService
        )
    }

    @Test
    fun `recordPlay updates DB playCount and lastPlayedAt`() {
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

        recentlyPlayedService.recordPlay(1L, 100L)

        val captor = ArgumentCaptor.forClass(MusicFile::class.java)
        verify(musicFileRepository).save(captor.capture())
        assertEquals(4, captor.value.playCount)
        assertNotNull(captor.value.lastPlayedAt)
    }

    private fun anyTrackIds(): Collection<Long> {
        anyCollection<Long>()
        return emptyList()
    }

    private fun <T> eqNonNull(value: T): T {
        eq(value)
        return value
    }

    @Test
    fun `recordPlay updates warm Caffeine cache order and trims to max 30 items`() {
        val user = User(id = 1L, providerId = "test", email = "test@example.com")
        val initialTracks = (1L..30L).map { id ->
            MusicFile(
                id = id,
                user = user,
                storageKey = "k$id",
                fileName = "song$id.mp3",
                fileSize = 1000L,
                title = "Song $id",
                lastPlayedAt = Instant.ofEpochMilli(id * 1000L)
            )
        }.reversed()

        given(
            musicFileRepository.findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(initialTracks)

        val newTrack = MusicFile(id = 31L, user = user, storageKey = "k31", fileName = "song31.mp3", fileSize = 1000L, title = "Song 31")
        given(musicFileRepository.findByIdAndUserId(31L, 1L)).willReturn(Optional.of(newTrack))
        given(musicFileRepository.save(any(MusicFile::class.java))).willAnswer { it.arguments[0] }
        given(
            musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = anyTrackIds(),
                userId = eq(1L),
                status = eqNonNull(MusicFileStatus.ACTIVE)
            )
        ).willReturn(listOf(newTrack) + initialTracks.take(29))

        // 1. Warm cache from DB
        recentlyPlayedService.getRecentlyPlayed(1L, 30)

        // 2. Record 31st track
        recentlyPlayedService.recordPlay(1L, 31L)

        // 3. Subsequent read hits Caffeine cache (DB top-30 query called only once)
        val result = recentlyPlayedService.getRecentlyPlayed(1L, 30)
        assertEquals(30, result.size)
        assertEquals(31L, result[0].id)
        verify(musicFileRepository, times(1))
            .findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(1L, MusicFileStatus.ACTIVE)
    }

    @Test
    fun `getRecentlyPlayed falls back to DB on cold start and warms Caffeine cache`() {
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
            lyrics = "Some long lyrics",
            lastPlayedAt = Instant.ofEpochMilli(2000000L)
        )

        given(
            musicFileRepository.findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track2, track1))
        given(
            musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = listOf(60L, 50L),
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track1, track2))

        val first = recentlyPlayedService.getRecentlyPlayed(1L, 20)
        assertEquals(2, first.size)
        assertEquals(60L, first[0].id)
        assertNull(first[0].lyrics)
        assertEquals(50L, first[1].id)

        // Second call uses warmed Caffeine cache
        val second = recentlyPlayedService.getRecentlyPlayed(1L, 20)
        assertEquals(2, second.size)
        assertEquals(60L, second[0].id)
        assertEquals(50L, second[1].id)
        verify(musicFileRepository, times(1))
            .findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(1L, MusicFileStatus.ACTIVE)
    }

    @Test
    fun `getRecentlyPlayed returns empty list when DB has no played tracks`() {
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
