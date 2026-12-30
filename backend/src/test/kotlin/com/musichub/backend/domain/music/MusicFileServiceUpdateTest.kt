package com.musichub.backend.domain.music

import com.musichub.backend.domain.metadata.MetadataReader
import com.musichub.backend.domain.metadata.MetadataWriter
import com.musichub.backend.domain.storage.PresignedGetUrl
import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.domain.user.User
import com.musichub.backend.domain.user.UserRepository
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.data.domain.PageImpl
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.SliceImpl
import org.springframework.data.domain.Sort
import org.mockito.BDDMockito.given
import org.mockito.BDDMockito.verify
import org.mockito.Mockito
import org.mockito.Mockito.mock
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.*

class MusicFileServiceUpdateTest {

    private lateinit var musicFileRepository: MusicFileRepository
    private lateinit var musicFileSummaryRepository: MusicFileSummaryRepository
    private lateinit var userRepository: UserRepository
    private lateinit var storageService: StorageService
    private lateinit var metadataReader: MetadataReader
    private lateinit var metadataWriter: MetadataWriter
    private lateinit var musicFileService: MusicFileService

    private fun <T> eqNonNull(value: T): T {
        Mockito.eq(value)
        return value
    }

    private fun anyFile(): File {
        Mockito.any(File::class.java)
        return File("dummy")
    }

    private fun anyInputStream(): InputStream {
        Mockito.any(InputStream::class.java)
        return ByteArrayInputStream(ByteArray(0))
    }

    @BeforeEach
    fun setUp() {
        musicFileRepository = mock(MusicFileRepository::class.java)
        musicFileSummaryRepository = mock(MusicFileSummaryRepository::class.java)
        userRepository = mock(UserRepository::class.java)
        storageService = mock(StorageService::class.java)
        metadataReader = mock(MetadataReader::class.java)
        metadataWriter = mock(MetadataWriter::class.java)

        musicFileService = MusicFileService(
            musicFileRepository = musicFileRepository,
            musicFileSummaryRepository = musicFileSummaryRepository,
            userRepository = userRepository,
            storageService = storageService,
            metadataReader = metadataReader,
            metadataWriter = metadataWriter,
            systemMaxBytes = 10_000_000_000L,
            perUserMaxBytes = 2_000_000_000L
        )
    }

    @Test
    fun `updateMetadata updates database entity immediately and marks tagSyncStatus as SYNCING`() {
        val user = User(id = 1L, providerId = "test", email = "test@test.com")
        val musicFile = MusicFile(
            id = 100L,
            user = user,
            storageKey = "users/1/audio/track.mp3",
            fileName = "track.mp3",
            fileSize = 1024L,
            title = "Old Title",
            artist = "Old Artist",
            tagSyncStatus = TagSyncStatus.SYNCED
        )

        given(musicFileRepository.findByIdAndUserId(100L, 1L)).willReturn(Optional.of(musicFile))
        given(musicFileRepository.findById(100L)).willReturn(Optional.of(musicFile))
        given(storageService.getObject("users/1/audio/track.mp3"))
            .willReturn(ByteArrayInputStream("dummy audio content".toByteArray()))

        val request = UpdateMusicMetadataRequest(
            title = "New Title",
            artist = "New Artist",
            album = "New Album",
            year = 2024,
            genre = "Rock",
            trackNumber = 3,
            lyrics = "New Lyrics"
        )

        val result = musicFileService.updateMetadata(1L, 100L, request)

        assertEquals("New Title", result.title)
        assertEquals("New Artist", result.artist)
        assertEquals("New Album", result.album)
        assertEquals(2024, result.year)
        assertEquals("Rock", result.genre)
        assertEquals(3, result.trackNumber)
        assertEquals("New Lyrics", result.lyrics)
        assertEquals(TagSyncStatus.SYNCING, result.tagSyncStatus)
    }

    @Test
    fun `rewriteR2Tags downloads from R2 rewrites tags and marks tagSyncStatus as SYNCED`() {
        val user = User(id = 1L, providerId = "test", email = "test@test.com")
        val musicFile = MusicFile(
            id = 100L,
            user = user,
            storageKey = "users/1/audio/track.mp3",
            fileName = "track.mp3",
            fileSize = 1024L,
            title = "Old Title",
            artist = "Old Artist",
            tagSyncStatus = TagSyncStatus.SYNCING
        )

        given(musicFileRepository.findById(100L)).willReturn(Optional.of(musicFile))
        given(storageService.getObject("users/1/audio/track.mp3"))
            .willReturn(ByteArrayInputStream("dummy audio content".toByteArray()))

        val request = UpdateMusicMetadataRequest(
            title = "New Title",
            artist = "New Artist",
            album = "New Album",
            year = 2024,
            genre = "Rock",
            trackNumber = 3,
            lyrics = "New Lyrics"
        )

        musicFileService.rewriteR2Tags(100L, request)

        assertEquals(TagSyncStatus.SYNCED, musicFile.tagSyncStatus)
        verify(metadataWriter).updateTags(
            file = anyFile(),
            title = eqNonNull("New Title"),
            artist = eqNonNull("New Artist"),
            album = eqNonNull("New Album"),
            year = eqNonNull(2024),
            genre = eqNonNull("Rock"),
            trackNumber = eqNonNull(3),
            lyrics = eqNonNull("New Lyrics")
        )

        verify(storageService).upload(
            key = eqNonNull("users/1/audio/track.mp3"),
            inputStream = anyInputStream(),
            contentLength = Mockito.anyLong(),
            mimeType = eqNonNull("audio/mpeg")
        )
    }

    @Test
    fun `rewriteR2Tags marks tagSyncStatus as FAILED when exception occurs`() {
        val user = User(id = 1L, providerId = "test", email = "test@test.com")
        val musicFile = MusicFile(
            id = 100L,
            user = user,
            storageKey = "users/1/audio/track.mp3",
            fileName = "track.mp3",
            fileSize = 1024L,
            title = "Old Title",
            artist = "Old Artist",
            tagSyncStatus = TagSyncStatus.SYNCING
        )

        given(musicFileRepository.findById(100L)).willReturn(Optional.of(musicFile))
        given(storageService.getObject("users/1/audio/track.mp3"))
            .willThrow(RuntimeException("R2 connection timeout"))

        val request = UpdateMusicMetadataRequest(title = "New Title")

        musicFileService.rewriteR2Tags(100L, request)

        assertEquals(TagSyncStatus.FAILED, musicFile.tagSyncStatus)
        verify(musicFileRepository).save(musicFile)
    }

    @Test
    fun `getSyncStatus returns current tagSyncStatus`() {
        val user = User(id = 1L, providerId = "test", email = "test@test.com")
        val musicFile = MusicFile(
            id = 100L,
            user = user,
            storageKey = "users/1/audio/track.mp3",
            fileName = "track.mp3",
            fileSize = 1024L,
            tagSyncStatus = TagSyncStatus.SYNCING
        )

        given(musicFileRepository.findByIdAndUserId(100L, 1L)).willReturn(Optional.of(musicFile))

        val status = musicFileService.getSyncStatus(1L, 100L)
        assertEquals(TagSyncStatus.SYNCING, status)
    }

    @Test
    fun `resyncTags marks tagSyncStatus as SYNCING and saves to database`() {
        val user = User(id = 1L, providerId = "test", email = "test@test.com")
        val musicFile = MusicFile(
            id = 100L,
            user = user,
            storageKey = "users/1/audio/track.mp3",
            fileName = "track.mp3",
            fileSize = 1024L,
            title = "Existing Title",
            tagSyncStatus = TagSyncStatus.FAILED
        )

        given(musicFileRepository.findByIdAndUserId(100L, 1L)).willReturn(Optional.of(musicFile))
        given(musicFileRepository.findById(100L)).willReturn(Optional.of(musicFile))
        given(storageService.getObject("users/1/audio/track.mp3"))
            .willReturn(ByteArrayInputStream("dummy audio content".toByteArray()))

        val status = musicFileService.resyncTags(1L, 100L)

        assertEquals(TagSyncStatus.SYNCING, status)
        verify(musicFileRepository, Mockito.atLeastOnce()).save(musicFile)
    }

    @Test
    fun `updateMetadata throws NoSuchElementException when track is not found or not owned`() {
        given(musicFileRepository.findByIdAndUserId(999L, 1L)).willReturn(Optional.empty())

        val request = UpdateMusicMetadataRequest(title = "New Title")

        assertThrows<NoSuchElementException> {
            musicFileService.updateMetadata(1L, 999L, request)
        }
    }

    @Test
    fun `listMusicFiles uses Korean priority sorting when unsorted or sorted by title asc`() {
        val track = MusicFileSummary(
            id = 1L,
            userId = 1L,
            fileName = "가나다.mp3",
            fileSize = 100L,
            title = "가나다"
        )
        val expectedPage = PageImpl(listOf(track))

        given(musicFileSummaryRepository.findAllByUserIdAndStatusOrderByKoreanPriority(1L, PageRequest.of(0, 30)))
            .willReturn(expectedPage)

        val resultUnsorted = musicFileService.listMusicFiles(1L, PageRequest.of(0, 30))
        assertEquals(1, resultUnsorted.totalElements)
        verify(musicFileSummaryRepository).findAllByUserIdAndStatusOrderByKoreanPriority(1L, PageRequest.of(0, 30))

        val resultTitleAsc = musicFileService.listMusicFiles(1L, PageRequest.of(0, 30, Sort.by("title").ascending()))
        assertEquals(1, resultTitleAsc.totalElements)
        verify(musicFileSummaryRepository, Mockito.times(2)).findAllByUserIdAndStatusOrderByKoreanPriority(1L, PageRequest.of(0, 30))
    }

    @Test
    fun `listMusicFiles delegates to standard repository method when non-title sort is specified`() {
        val pageable = PageRequest.of(0, 30, Sort.by("createdAt").descending())
        val expectedPage = PageImpl(emptyList<MusicFileSummary>())

        given(musicFileSummaryRepository.findAllByUserIdAndStatus(1L, MusicFileStatus.ACTIVE, pageable))
            .willReturn(expectedPage)

        val result = musicFileService.listMusicFiles(1L, pageable)
        assertEquals(0, result.totalElements)
        verify(musicFileSummaryRepository).findAllByUserIdAndStatus(1L, MusicFileStatus.ACTIVE, pageable)
    }

    @Test
    fun `listMusicFiles trims search keyword and queries search repository method`() {
        val track = MusicFileSummary(
            id = 2L,
            userId = 1L,
            fileName = "밤편지.mp3",
            fileSize = 200L,
            title = "밤편지",
            artist = "아이유"
        )
        val expectedPage = PageImpl(listOf(track))
        val pageable = PageRequest.of(0, 50, Sort.by("title").ascending())

        given(
            musicFileSummaryRepository.searchAllByUserIdAndStatusOrderByKoreanPriority(
                userId = 1L,
                search = "아이유",
                pageable = PageRequest.of(0, 50)
            )
        ).willReturn(expectedPage)

        val result = musicFileService.listMusicFiles(1L, pageable, "  아이유  ")
        assertEquals(1, result.totalElements)
        verify(musicFileSummaryRepository).searchAllByUserIdAndStatusOrderByKoreanPriority(
            userId = 1L,
            search = "아이유",
            pageable = PageRequest.of(0, 50)
        )
    }

    @Test
    fun `listAllMusicFiles uses Korean priority sorting when unsorted or sorted by title asc`() {
        val track = MusicFileSummary(
            id = 3L,
            userId = 1L,
            fileName = "가나다.mp3",
            fileSize = 300L,
            title = "가나다"
        )

        given(musicFileSummaryRepository.findAllListByUserIdAndStatusOrderByKoreanPriority(1L))
            .willReturn(listOf(track))

        val resultUnsorted = musicFileService.listAllMusicFiles(1L, Sort.unsorted())
        assertEquals(1, resultUnsorted.size)

        val resultTitleAsc = musicFileService.listAllMusicFiles(1L, Sort.by("title").ascending())
        assertEquals(1, resultTitleAsc.size)

        verify(musicFileSummaryRepository, Mockito.times(2)).findAllListByUserIdAndStatusOrderByKoreanPriority(1L)
    }

    @Test
    fun `listAllMusicFiles trims search keyword and delegates non-title sort`() {
        val track = MusicFileSummary(
            id = 4L,
            userId = 1L,
            fileName = "밤편지.mp3",
            fileSize = 400L,
            title = "밤편지",
            artist = "아이유"
        )
        val nonTitleSort = Sort.by("createdAt").descending()

        given(musicFileSummaryRepository.searchAllListByUserIdAndStatusOrderByKoreanPriority(1L, "아이유"))
            .willReturn(listOf(track))
        given(musicFileSummaryRepository.findAllByUserIdAndStatus(1L, MusicFileStatus.ACTIVE, nonTitleSort))
            .willReturn(emptyList())

        val searchResult = musicFileService.listAllMusicFiles(1L, Sort.by("title").ascending(), "  아이유 ")
        assertEquals(1, searchResult.size)
        verify(musicFileSummaryRepository).searchAllListByUserIdAndStatusOrderByKoreanPriority(1L, "아이유")

        val sortedResult = musicFileService.listAllMusicFiles(1L, nonTitleSort, "   ")
        assertTrue(sortedResult.isEmpty())
        verify(musicFileSummaryRepository).findAllByUserIdAndStatus(1L, MusicFileStatus.ACTIVE, nonTitleSort)
    }

    @Test
    fun `rewriteR2Tags fetches latest entity and preserves cleared metadata when saving SYNCED status`() {
        val user = User(id = 1L, providerId = "test", email = "test@test.com")
        // Stale snapshot before metadata update
        val staleTrack = MusicFile(
            id = 200L,
            user = user,
            storageKey = "users/1/audio/track2.mp3",
            fileName = "track2.mp3",
            fileSize = 1000L,
            title = "Track 2",
            album = "Old Album",
            tagSyncStatus = TagSyncStatus.SYNCING
        )
        // Latest entity in DB after user cleared album
        val latestTrack = MusicFile(
            id = 200L,
            user = user,
            storageKey = "users/1/audio/track2.mp3",
            fileName = "track2.mp3",
            fileSize = 1000L,
            title = "Track 2",
            album = null,
            tagSyncStatus = TagSyncStatus.SYNCING
        )

        // First findById for downloading R2 file returns stale or latest, second findById returns latest
        given(musicFileRepository.findById(200L))
            .willReturn(Optional.of(staleTrack))
            .willReturn(Optional.of(latestTrack))

        given(storageService.getObject("users/1/audio/track2.mp3"))
            .willReturn(ByteArrayInputStream("dummy content".toByteArray()))

        val request = UpdateMusicMetadataRequest(
            title = "Track 2",
            album = null
        )

        musicFileService.rewriteR2Tags(200L, request)

        // Verify that the saved entity has album as null and tagSyncStatus as SYNCED
        assertEquals(TagSyncStatus.SYNCED, latestTrack.tagSyncStatus)
        assertNull(latestTrack.album)
        verify(musicFileRepository).save(latestTrack)
    }

    private fun suggestionRow(artist: String?, album: String?): ArtistAlbumSuggestion =
        object : ArtistAlbumSuggestion {
            override val artist: String? = artist
            override val album: String? = album
        }

    @Test
    fun `getMetadataSuggestions returns all distinct artists and albums via single query when artist is null or blank`() {
        val userId = 1L
        given(musicFileRepository.findDistinctArtistAndAlbumSuggestions(userId, MusicFileStatus.ACTIVE))
            .willReturn(
                listOf(
                    suggestionRow("Taeyeon", "INVU"),
                    suggestionRow("IU", "LILAC"),
                    suggestionRow("IU", "Palette"),
                    suggestionRow("NewJeans", "Get Up"),
                    suggestionRow("IU", "LILAC")
                )
            )

        val result = musicFileService.getMetadataSuggestions(userId, null)

        assertEquals(listOf("IU", "NewJeans", "Taeyeon"), result.artists)
        assertEquals(listOf("Get Up", "INVU", "LILAC", "Palette"), result.albums)

        val blankResult = musicFileService.getMetadataSuggestions(userId, "   ")
        assertEquals(listOf("Get Up", "INVU", "LILAC", "Palette"), blankResult.albums)
        verify(musicFileRepository, Mockito.times(2)).findDistinctArtistAndAlbumSuggestions(userId, MusicFileStatus.ACTIVE)
    }

    @Test
    fun `getMetadataSuggestions prioritizes artist albums in single query when artist is provided`() {
        val userId = 1L
        given(musicFileRepository.findDistinctArtistAndAlbumSuggestions(userId, MusicFileStatus.ACTIVE))
            .willReturn(
                listOf(
                    suggestionRow("NewJeans", "Get Up"),
                    suggestionRow("IU", "Palette"),
                    suggestionRow("Taeyeon", "INVU"),
                    suggestionRow("IU", "LILAC"),
                    suggestionRow("Other", "Palette"),
                    suggestionRow(null, "OST")
                )
            )

        val result = musicFileService.getMetadataSuggestions(userId, "  iu  ")

        assertEquals(listOf("IU", "NewJeans", "Other", "Taeyeon"), result.artists)
        // Artist's albums ("LILAC", "Palette") should appear first without duplicates, followed by others
        assertEquals(listOf("LILAC", "Palette", "Get Up", "INVU", "OST"), result.albums)
        verify(musicFileRepository, Mockito.times(1)).findDistinctArtistAndAlbumSuggestions(userId, MusicFileStatus.ACTIVE)
    }

    @Test
    fun `getLibrarySummary returns total active track count and up to 3 recent artwork track ids`() {
        given(musicFileRepository.countByUserIdAndStatus(1L, MusicFileStatus.ACTIVE)).willReturn(142L)
        given(
            musicFileRepository.findRecentArtworkTargets(
                userId = 1L,
                status = MusicFileStatus.ACTIVE,
                pageable = PageRequest.of(0, 3)
            )
        ).willReturn(listOf(artworkTarget(101L), artworkTarget(102L)))

        val summary = musicFileService.getLibrarySummary(1L)

        assertEquals(142L, summary.totalTrackCount)
        assertEquals(listOf(101L, 102L), summary.recentArtworkTrackIds)
        Mockito.verifyNoInteractions(storageService)
    }

    private fun artworkTarget(id: Long): RecentArtworkTarget = object : RecentArtworkTarget {
        override val id: Long = id
    }

    @Test
    fun `updateMetadata preserves existing lyrics when request lyrics is null`() {
        val user = User(id = 1L, providerId = "test", email = "test@test.com")
        val musicFile = MusicFile(
            id = 300L,
            user = user,
            storageKey = "users/1/audio/track3.mp3",
            fileName = "track3.mp3",
            fileSize = 1024L,
            title = "Old Title",
            lyrics = "Existing Verse 1\nExisting Chorus",
            tagSyncStatus = TagSyncStatus.SYNCED
        )

        given(musicFileRepository.findByIdAndUserId(300L, 1L)).willReturn(Optional.of(musicFile))
        given(musicFileRepository.findById(300L)).willReturn(Optional.of(musicFile))
        given(storageService.getObject("users/1/audio/track3.mp3"))
            .willReturn(ByteArrayInputStream("dummy audio".toByteArray()))

        val result = musicFileService.updateMetadata(
            1L,
            300L,
            UpdateMusicMetadataRequest(
                title = "Updated Title",
                artist = "Artist",
                lyrics = null
            )
        )

        assertEquals("Updated Title", result.title)
        assertEquals("Existing Verse 1\nExisting Chorus", result.lyrics)
    }

    @Test
    fun `toDto omits lyrics when includeLyrics is false`() {
        val user = User(id = 1L, providerId = "test", email = "test@test.com")
        val musicFile = MusicFile(
            id = 400L,
            user = user,
            storageKey = "users/1/audio/track4.mp3",
            fileName = "track4.mp3",
            fileSize = 1024L,
            title = "Track 4",
            lyrics = "Secret Lyrics"
        )

        val listDto = musicFileService.toDto(musicFile, includeLyrics = false)
        val detailDto = musicFileService.toDto(musicFile, includeLyrics = true)

        assertNull(listDto.lyrics)
        assertEquals("Secret Lyrics", detailDto.lyrics)
    }

    @Test
    fun `toListDto omits artwork URL signing so list metadata can return immediately`() {
        val track = MusicFileSummary(
            id = 401L,
            userId = 1L,
            fileName = "track4.mp3",
            fileSize = 1024L,
            title = "Track 4",
            artworkStorageKey = "users/1/artwork/track4.jpg"
        )

        val dto = musicFileService.toListDto(track)

        assertTrue(dto.hasArtwork)
        assertNull(dto.artworkUrl)
        Mockito.verifyNoInteractions(storageService)
    }

    @Test
    fun `listMusicFilesSlice skips count queries across Korean priority, search, and custom sort`() {
        val track = MusicFileSummary(
            id = 500L,
            userId = 1L,
            fileName = "밤편지.mp3",
            fileSize = 500L,
            title = "밤편지"
        )
        val expectedSlice = SliceImpl(listOf(track), PageRequest.of(1, 50), true)

        given(musicFileSummaryRepository.findSliceByUserIdAndStatusOrderByKoreanPriority(1L, PageRequest.of(1, 50)))
            .willReturn(expectedSlice)
        given(musicFileSummaryRepository.searchSliceByUserIdAndStatusOrderByKoreanPriority(1L, "밤편지", PageRequest.of(1, 50)))
            .willReturn(expectedSlice)
        val customPageable = PageRequest.of(1, 50, Sort.by("createdAt").descending())
        given(musicFileSummaryRepository.queryByUserIdAndStatus(1L, MusicFileStatus.ACTIVE, customPageable))
            .willReturn(SliceImpl(emptyList(), customPageable, false))

        val defaultSlice = musicFileService.listMusicFilesSlice(1L, PageRequest.of(1, 50, Sort.by("title").ascending()))
        assertTrue(defaultSlice.hasNext())
        verify(musicFileSummaryRepository).findSliceByUserIdAndStatusOrderByKoreanPriority(1L, PageRequest.of(1, 50))

        val searchSlice = musicFileService.listMusicFilesSlice(1L, PageRequest.of(1, 50), "  밤편지  ")
        assertTrue(searchSlice.hasNext())
        verify(musicFileSummaryRepository).searchSliceByUserIdAndStatusOrderByKoreanPriority(1L, "밤편지", PageRequest.of(1, 50))

        val customSlice = musicFileService.listMusicFilesSlice(1L, customPageable)
        assertFalse(customSlice.hasNext())
        verify(musicFileSummaryRepository).queryByUserIdAndStatus(1L, MusicFileStatus.ACTIVE, customPageable)
    }

    @Test
    fun `MusicFile refreshSortKeys classifies Korean, English, digit, and other prefixes and updates on metadata edit`() {
        val user = User(id = 1L, providerId = "test", email = "test@test.com")

        val korean = MusicFile(user = user, storageKey = "s1", fileName = "a.mp3", fileSize = 1L, title = "  가나다")
        val english = MusicFile(user = user, storageKey = "s2", fileName = "b.mp3", fileSize = 1L, title = "  Apple")
        val digit = MusicFile(user = user, storageKey = "s3", fileName = "c.mp3", fileSize = 1L, title = "100%")
        val symbol = MusicFile(user = user, storageKey = "s4", fileName = "#tag.mp3", fileSize = 1L, title = null)

        assertEquals(1.toShort(), korean.sortBucket)
        assertEquals("가나다", korean.sortKey)
        assertEquals(2.toShort(), english.sortBucket)
        assertEquals("apple", english.sortKey)
        assertEquals(3.toShort(), digit.sortBucket)
        assertEquals("100%", digit.sortKey)
        assertEquals(4.toShort(), symbol.sortBucket)
        assertEquals("#tag.mp3", symbol.sortKey)

        given(musicFileRepository.findByIdAndUserId(501L, 1L)).willReturn(Optional.of(english))
        val updated = musicFileService.updateMetadata(1L, 501L, UpdateMusicMetadataRequest(title = "다람쥐"))
        assertEquals(1.toShort(), updated.sortBucket)
        assertEquals("다람쥐", updated.sortKey)
    }

    @Test
    fun `getStreamingUrl uses lightweight projection and returns presigned expiry without mutating track`() {
        val target = object : MusicFileStreamTarget {
            override val storageKey: String = "users/test@test.com/audio/stream.mp3"
            override val durationMs: Long = 215_000L
        }
        given(musicFileRepository.findStreamingTargetByIdAndUserId(77L, 1L))
            .willReturn(Optional.of(target))
        given(storageService.generatePresignedGetUrlWithExpiry(target.storageKey))
            .willReturn(PresignedGetUrl("https://r2/stream.mp3", 3120L))

        val result = musicFileService.getStreamingUrl(1L, 77L)

        assertEquals("https://r2/stream.mp3", result.playUrl)
        assertEquals(215_000L, result.durationMs)
        assertEquals(3120L, result.expiresInSeconds)
        verify(musicFileRepository).findStreamingTargetByIdAndUserId(77L, 1L)
        verify(musicFileRepository, Mockito.never()).findByIdAndUserId(77L, 1L)
    }
}
