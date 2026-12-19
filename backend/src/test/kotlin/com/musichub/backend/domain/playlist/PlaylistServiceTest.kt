package com.musichub.backend.domain.playlist

import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.music.TagSyncStatus
import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.domain.user.User
import com.musichub.backend.domain.user.UserRepository
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyList
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock
import org.mockito.Mockito.times
import org.mockito.Mockito.verify
import java.time.Instant
import java.util.Optional

class PlaylistServiceTest {

    private lateinit var playlistRepository: PlaylistRepository
    private lateinit var playlistItemRepository: PlaylistItemRepository
    private lateinit var musicFileRepository: MusicFileRepository
    private lateinit var userRepository: UserRepository
    private lateinit var storageService: StorageService
    private lateinit var playlistService: PlaylistService

    private lateinit var user: User
    private lateinit var track1: MusicFile
    private lateinit var track2: MusicFile
    private lateinit var track3: MusicFile

    @BeforeEach
    fun setUp() {
        playlistRepository = mock(PlaylistRepository::class.java)
        playlistItemRepository = mock(PlaylistItemRepository::class.java)
        musicFileRepository = mock(MusicFileRepository::class.java)
        userRepository = mock(UserRepository::class.java)
        storageService = mock(StorageService::class.java)

        playlistService = PlaylistService(
            playlistRepository = playlistRepository,
            playlistItemRepository = playlistItemRepository,
            musicFileRepository = musicFileRepository,
            userRepository = userRepository,
            storageService = storageService
        )

        user = User(id = 1L, providerId = "u1", email = "user@example.com")
        track1 = MusicFile(
            id = 10L,
            user = user,
            storageKey = "users/1/audio/10.mp3",
            fileName = "song1.mp3",
            fileSize = 1000L,
            title = "Song 1",
            durationMs = 120000L,
            artworkStorageKey = "users/1/artwork/10.jpg"
        )
        track2 = MusicFile(
            id = 20L,
            user = user,
            storageKey = "users/1/audio/20.mp3",
            fileName = "song2.mp3",
            fileSize = 2000L,
            title = "Song 2",
            durationMs = 180000L,
            artworkStorageKey = "users/1/artwork/20.jpg"
        )
        track3 = MusicFile(
            id = 30L,
            user = user,
            storageKey = "users/1/audio/30.mp3",
            fileName = "song3.mp3",
            fileSize = 1500L,
            title = "Song 3",
            durationMs = 90000L,
            artworkStorageKey = null
        )
    }

    @Test
    fun `listPlaylists aggregates counts and durations via DB stats projection`() {
        val playlist = Playlist(id = 5L, user = user, name = "Night Drive", description = "Chill")
        val stats = object : PlaylistStatsProjection {
            override val playlistId: Long = 5L
            override val trackCount: Long = 4L
            override val totalDurationMs: Long = 120000L + 120000L + 180000L + 90000L
        }

        given(playlistRepository.findAllByUserIdOrderByUpdatedAtDescIdDesc(1L)).willReturn(listOf(playlist))
        given(playlistItemRepository.aggregateStatsByPlaylistIdsAndStatus(listOf(5L)))
            .willReturn(listOf(stats))

        val result = playlistService.listPlaylists(1L)

        assertEquals(1, result.size)
        val summary = result[0]
        assertEquals(4, summary.trackCount)
        assertEquals(510000L, summary.totalDurationMs)
        assertTrue(summary.coverArtworkUrls.isEmpty())
    }

    @Test
    fun `createPlaylist allows initial duplicate tracks and preserves order`() {
        given(userRepository.findById(1L)).willReturn(Optional.of(user))
        given(
            musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = listOf(10L, 20L),
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track1, track2))
        given(playlistRepository.save(any(Playlist::class.java))).willAnswer { invocation ->
            val p = invocation.arguments[0] as Playlist
            Playlist(id = 7L, user = p.user, name = p.name, description = p.description)
        }
        given(playlistItemRepository.saveAll(anyList())).willAnswer { invocation ->
            @Suppress("UNCHECKED_CAST")
            invocation.arguments[0] as List<PlaylistItem>
        }
        given(storageService.generatePresignedGetUrl("users/1/artwork/10.jpg")).willReturn("https://cdn/10.jpg")
        given(storageService.generatePresignedGetUrl("users/1/artwork/20.jpg")).willReturn("https://cdn/20.jpg")

        val result = playlistService.createPlaylist(
            userId = 1L,
            name = "  Focus Mix  ",
            description = "  Deep work  ",
            musicFileIds = listOf(10L, 20L, 10L)
        )

        assertEquals(7L, result.id)
        assertEquals("Focus Mix", result.name)
        assertEquals("Deep work", result.description)
        assertEquals(3, result.trackCount)
        assertEquals(420000L, result.totalDurationMs)
    }

    @Test
    fun `addTracks appends duplicate tracks after existing max position`() {
        val playlist = Playlist(id = 5L, user = user, name = "Mix")
        val existing = PlaylistItem(id = 100L, playlist = playlist, musicFile = track1, position = 0)

        given(playlistRepository.findByIdAndUserId(5L, 1L)).willReturn(Optional.of(playlist))
        given(
            musicFileRepository.findAllByIdInAndUserIdAndStatus(
                ids = listOf(10L, 20L),
                userId = 1L,
                status = MusicFileStatus.ACTIVE
            )
        ).willReturn(listOf(track1, track2))
        given(playlistItemRepository.findAllWithMusicFileByPlaylistIdOrderByPosition(5L))
            .willReturn(listOf(existing))
        given(playlistItemRepository.saveAll(anyList())).willAnswer { invocation ->
            @Suppress("UNCHECKED_CAST")
            val saved = invocation.arguments[0] as List<PlaylistItem>
            assertEquals(1, saved[0].position)
            assertEquals(10L, saved[0].musicFile.id)
            assertEquals(2, saved[1].position)
            assertEquals(20L, saved[1].musicFile.id)
            saved
        }

        val response = playlistService.addTracks(1L, 5L, listOf(10L, 20L))

        assertEquals(2, response.addedCount)
        assertEquals(3, response.totalTrackCount)
    }

    @Test
    fun `removeTrack removes single occurrence by itemId and compacts remaining positions`() {
        val playlist = Playlist(id = 5L, user = user, name = "Mix")
        val item1 = PlaylistItem(id = 101L, playlist = playlist, musicFile = track1, position = 0)
        val item2 = PlaylistItem(id = 102L, playlist = playlist, musicFile = track2, position = 1)
        val item3 = PlaylistItem(id = 103L, playlist = playlist, musicFile = track1, position = 2)

        given(playlistRepository.findByIdAndUserId(5L, 1L)).willReturn(Optional.of(playlist))
        given(playlistItemRepository.findByIdAndPlaylistId(101L, 5L)).willReturn(Optional.of(item1))
        given(playlistItemRepository.findAllWithMusicFileByPlaylistIdOrderByPosition(5L))
            .willReturn(listOf(item2, item3))

        playlistService.removeTrack(1L, 5L, 101L)

        verify(playlistItemRepository).delete(item1)
        verify(playlistItemRepository).flush()
        assertEquals(0, item2.position)
        assertEquals(1, item3.position)
    }

    @Test
    fun `reorderTracks updates positions when orderedItemIds matches current item set`() {
        val playlist = Playlist(id = 5L, user = user, name = "Mix")
        val item1 = PlaylistItem(id = 101L, playlist = playlist, musicFile = track1, position = 0)
        val item2 = PlaylistItem(id = 102L, playlist = playlist, musicFile = track2, position = 1)
        val item3 = PlaylistItem(id = 103L, playlist = playlist, musicFile = track1, position = 2)

        given(playlistRepository.findByIdAndUserId(5L, 1L)).willReturn(Optional.of(playlist))
        given(playlistItemRepository.findAllWithMusicFileByPlaylistIdOrderByPosition(5L))
            .willReturn(listOf(item1, item2, item3))

        val result = playlistService.reorderTracks(1L, 5L, listOf(103L, 101L, 102L))

        assertEquals(0, item3.position)
        assertEquals(1, item1.position)
        assertEquals(2, item2.position)
        assertEquals(listOf(103L, 101L, 102L), result.items.map { it.itemId })
    }

    @Test
    fun `reorderTracks rejects mismatched or duplicate item ids`() {
        val playlist = Playlist(id = 5L, user = user, name = "Mix")
        val item1 = PlaylistItem(id = 101L, playlist = playlist, musicFile = track1, position = 0)
        val item2 = PlaylistItem(id = 102L, playlist = playlist, musicFile = track2, position = 1)

        given(playlistRepository.findByIdAndUserId(5L, 1L)).willReturn(Optional.of(playlist))
        given(playlistItemRepository.findAllWithMusicFileByPlaylistIdOrderByPosition(5L))
            .willReturn(listOf(item1, item2))

        assertThrows(IllegalArgumentException::class.java) {
            playlistService.reorderTracks(1L, 5L, listOf(101L, 101L))
        }
    }

    @Test
    fun `getPlaylistDetail uses summary projection and reuses signed artwork urls`() {
        val playlist = Playlist(id = 5L, user = user, name = "Road Trip", description = "Fun")
        val now = Instant.now()
        val row1 = PlaylistItemSummaryRow(
            itemId = 101L,
            addedAt = now,
            id = 10L,
            fileName = "song1.mp3",
            title = "Song 1",
            artist = "Artist 1",
            album = "Album 1",
            year = 2024,
            genre = "Pop",
            trackNumber = 1,
            durationMs = 120000L,
            fileSize = 1000L,
            artworkStorageKey = "users/1/artwork/10.jpg",
            playCount = 2,
            lastPlayedAt = now,
            tagSyncStatus = TagSyncStatus.SYNCED,
            createdAt = now
        )
        val row2 = PlaylistItemSummaryRow(
            itemId = 102L,
            addedAt = now,
            id = 20L,
            fileName = "song2.mp3",
            title = "Song 2",
            artist = "Artist 2",
            album = "Album 2",
            year = 2024,
            genre = "Rock",
            trackNumber = 2,
            durationMs = 180000L,
            fileSize = 2000L,
            artworkStorageKey = "users/1/artwork/20.jpg",
            playCount = 0,
            lastPlayedAt = null,
            tagSyncStatus = TagSyncStatus.SYNCED,
            createdAt = now
        )
        val row3Duplicate = row1.copy(itemId = 103L)

        given(playlistRepository.findByIdAndUserId(5L, 1L)).willReturn(Optional.of(playlist))
        given(playlistItemRepository.findAllSummaryRowsByPlaylistIdAndStatusOrderByPosition(5L, MusicFileStatus.ACTIVE))
            .willReturn(listOf(row1, row2, row3Duplicate))
        given(storageService.generatePresignedGetUrl("users/1/artwork/10.jpg")).willReturn("https://cdn/10.jpg")
        given(storageService.generatePresignedGetUrl("users/1/artwork/20.jpg")).willReturn("https://cdn/20.jpg")

        val detail = playlistService.getPlaylistDetail(1L, 5L)

        assertEquals(3, detail.trackCount)
        assertEquals(420000L, detail.totalDurationMs)
        assertEquals(listOf("https://cdn/10.jpg", "https://cdn/20.jpg"), detail.coverArtworkUrls)
        assertNull(detail.items[0].track.lyrics)
        verify(storageService, times(2)).generatePresignedGetUrl("users/1/artwork/10.jpg")
        verify(storageService, times(1)).generatePresignedGetUrl("users/1/artwork/20.jpg")
    }

    @Test
    fun `getPlaylistDetail throws NoSuchElementException when playlist not owned`() {
        given(playlistRepository.findByIdAndUserId(99L, 1L)).willReturn(Optional.empty())

        assertThrows(NoSuchElementException::class.java) {
            playlistService.getPlaylistDetail(1L, 99L)
        }
    }
}
