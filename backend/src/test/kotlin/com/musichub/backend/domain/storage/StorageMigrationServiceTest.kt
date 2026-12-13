package com.musichub.backend.domain.storage

import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.user.User
import com.musichub.backend.domain.user.UserRepository
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyString
import org.mockito.BDDMockito.given
import org.mockito.Mockito.inOrder
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.springframework.data.domain.PageRequest
import java.util.Optional

class StorageMigrationServiceTest {

    private lateinit var musicFileRepository: MusicFileRepository
    private lateinit var userRepository: UserRepository
    private lateinit var storageService: StorageService
    private lateinit var storageKeyBuilder: StorageKeyBuilder
    private lateinit var migrationService: StorageMigrationService

    @BeforeEach
    fun setUp() {
        musicFileRepository = mock(MusicFileRepository::class.java)
        userRepository = mock(UserRepository::class.java)
        storageService = mock(StorageService::class.java)
        storageKeyBuilder = StorageKeyBuilder()

        migrationService = StorageMigrationService(
            musicFileRepository = musicFileRepository,
            userRepository = userRepository,
            storageService = storageService,
            storageKeyBuilder = storageKeyBuilder
        )
    }

    @Test
    fun `migrateLegacyKeys dryRun reports planned migrations and deleted cleanups without mutating R2 or DB`() {
        val user = User(id = 1L, providerId = "user@test.com", email = "user@test.com", storageUsedBytes = 5000L)
        val activeLegacy = MusicFile(
            id = 10L,
            user = user,
            storageKey = "users/1/audio/track1.mp3",
            fileName = "track1.mp3",
            fileSize = 3000L,
            artworkStorageKey = "users/1/artwork/art1.jpg",
            status = MusicFileStatus.ACTIVE
        )
        val deletedTrack = MusicFile(
            id = 11L,
            user = user,
            storageKey = "users/1/audio/deleted.mp3",
            fileName = "deleted.mp3",
            fileSize = 2000L,
            status = MusicFileStatus.DELETED
        )

        given(musicFileRepository.findLegacyOrDeletedStorageCandidates(PageRequest.of(0, 100)))
            .willReturn(listOf(activeLegacy, deletedTrack))

        val result = migrationService.migrateLegacyKeys(dryRun = true, limit = 100)

        assertEquals(true, result.dryRun)
        assertEquals(2, result.scannedCount)
        assertEquals(1, result.migratedCount)
        assertEquals(1, result.cleanedDeletedCount)
        assertEquals(0, result.failedCount)
        assertEquals(StorageMigrationAction.PLANNED_MIGRATE, result.items[0].action)
        assertEquals("users/user@test.com/audio/track1.mp3", result.items[0].newStorageKey)
        assertEquals("users/user@test.com/artwork/art1.jpg", result.items[0].newArtworkKey)
        assertEquals(StorageMigrationAction.PLANNED_CLEANUP_DELETED, result.items[1].action)

        verify(storageService, never()).copyObject(anyString(), anyString())
        verify(storageService, never()).delete(anyString())
        verify(musicFileRepository, never()).save(any(MusicFile::class.java))
        verify(musicFileRepository, never()).delete(any(MusicFile::class.java))
    }

    @Test
    fun `migrateLegacyKeys copies R2 objects updates DB then deletes legacy keys`() {
        val user = User(id = 1L, providerId = "user@test.com", email = "user@test.com")
        val track = MusicFile(
            id = 10L,
            user = user,
            storageKey = "users/1/audio/track1.mp3",
            fileName = "track1.mp3",
            fileSize = 3000L,
            artworkStorageKey = "users/1/artwork/art1.jpg",
            status = MusicFileStatus.ACTIVE
        )

        given(musicFileRepository.findLegacyOrDeletedStorageCandidates(PageRequest.of(0, 100)))
            .willReturn(listOf(track))
        given(storageService.exists("users/1/audio/track1.mp3")).willReturn(true)
        given(storageService.exists("users/1/artwork/art1.jpg")).willReturn(true)
        given(musicFileRepository.findById(10L)).willReturn(Optional.of(track))
        given(musicFileRepository.save(any(MusicFile::class.java))).willAnswer { it.getArgument<MusicFile>(0) }

        val result = migrationService.migrateLegacyKeys(dryRun = false, limit = 100)

        assertEquals(1, result.migratedCount)
        assertEquals(0, result.failedCount)
        assertEquals("users/user@test.com/audio/track1.mp3", track.storageKey)
        assertEquals("users/user@test.com/artwork/art1.jpg", track.artworkStorageKey)

        val order = inOrder(storageService, musicFileRepository)
        order.verify(storageService).copyObject("users/1/audio/track1.mp3", "users/user@test.com/audio/track1.mp3")
        order.verify(storageService).copyObject("users/1/artwork/art1.jpg", "users/user@test.com/artwork/art1.jpg")
        order.verify(musicFileRepository).save(track)
        order.verify(storageService).delete("users/1/audio/track1.mp3")
        order.verify(storageService).delete("users/1/artwork/art1.jpg")
    }

    @Test
    fun `migrateLegacyKeys cleans up DELETED track and recalculates user storageUsedBytes`() {
        val user = User(id = 1L, providerId = "user@test.com", email = "user@test.com", storageUsedBytes = 5000L)
        val deletedTrack = MusicFile(
            id = 11L,
            user = user,
            storageKey = "users/1/audio/deleted.mp3",
            fileName = "deleted.mp3",
            fileSize = 2000L,
            artworkStorageKey = "users/1/artwork/deleted-art.jpg",
            status = MusicFileStatus.DELETED
        )

        given(musicFileRepository.findLegacyOrDeletedStorageCandidates(PageRequest.of(0, 100)))
            .willReturn(listOf(deletedTrack))
        given(musicFileRepository.findById(11L)).willReturn(Optional.of(deletedTrack))
        given(musicFileRepository.sumFileSizeByUserId(1L)).willReturn(3000L)
        given(userRepository.save(any(User::class.java))).willAnswer { it.getArgument<User>(0) }

        val result = migrationService.migrateLegacyKeys(dryRun = false, limit = 100)

        assertEquals(1, result.cleanedDeletedCount)
        assertEquals(0, result.failedCount)
        assertEquals(3000L, user.storageUsedBytes)
        verify(musicFileRepository).delete(deletedTrack)
        verify(storageService).delete("users/1/audio/deleted.mp3")
        verify(storageService).delete("users/1/artwork/deleted-art.jpg")
    }

    @Test
    fun `migrateLegacyKeys fails cleanly without touching DB when R2 source object is missing`() {
        val user = User(id = 1L, providerId = "user@test.com", email = "user@test.com")
        val track = MusicFile(
            id = 12L,
            user = user,
            storageKey = "users/1/audio/missing.mp3",
            fileName = "missing.mp3",
            fileSize = 1000L,
            status = MusicFileStatus.ACTIVE
        )

        given(musicFileRepository.findLegacyOrDeletedStorageCandidates(PageRequest.of(0, 100)))
            .willReturn(listOf(track))
        given(storageService.exists("users/1/audio/missing.mp3")).willReturn(false)

        val result = migrationService.migrateLegacyKeys(dryRun = false, limit = 100)

        assertEquals(0, result.migratedCount)
        assertEquals(1, result.failedCount)
        assertEquals(StorageMigrationAction.FAILED, result.items[0].action)
        assertEquals("users/1/audio/missing.mp3", track.storageKey)
        verify(storageService, never()).copyObject(anyString(), anyString())
        verify(musicFileRepository, never()).save(any(MusicFile::class.java))
    }

    @Test
    fun `migrateLegacyKeys rolls back copied R2 object if DB save throws`() {
        val user = User(id = 1L, providerId = "user@test.com", email = "user@test.com")
        val track = MusicFile(
            id = 13L,
            user = user,
            storageKey = "users/1/audio/track13.mp3",
            fileName = "track13.mp3",
            fileSize = 1000L,
            status = MusicFileStatus.ACTIVE
        )

        given(musicFileRepository.findLegacyOrDeletedStorageCandidates(PageRequest.of(0, 100)))
            .willReturn(listOf(track))
        given(storageService.exists("users/1/audio/track13.mp3")).willReturn(true)
        given(musicFileRepository.findById(13L)).willReturn(Optional.of(track))
        given(musicFileRepository.save(any(MusicFile::class.java))).willThrow(RuntimeException("DB failure"))

        val result = migrationService.migrateLegacyKeys(dryRun = false, limit = 100)

        assertEquals(1, result.failedCount)
        assertEquals(0, result.migratedCount)
        verify(storageService).copyObject("users/1/audio/track13.mp3", "users/user@test.com/audio/track13.mp3")
        verify(storageService).delete("users/user@test.com/audio/track13.mp3")
        verify(storageService, never()).delete("users/1/audio/track13.mp3")
    }

    @Test
    fun `migrateLegacyKeys skips already migrated email keys`() {
        val user = User(id = 1L, providerId = "user@test.com", email = "user@test.com")
        val track = MusicFile(
            id = 14L,
            user = user,
            storageKey = "users/user@test.com/audio/already.mp3",
            fileName = "already.mp3",
            fileSize = 1000L,
            status = MusicFileStatus.ACTIVE
        )

        given(musicFileRepository.findLegacyOrDeletedStorageCandidates(PageRequest.of(0, 100)))
            .willReturn(listOf(track))

        val result = migrationService.migrateLegacyKeys(dryRun = false, limit = 100)

        assertEquals(1, result.skippedCount)
        assertNull(result.items[0].newStorageKey)
        verify(storageService, never()).copyObject(anyString(), anyString())
    }
}
