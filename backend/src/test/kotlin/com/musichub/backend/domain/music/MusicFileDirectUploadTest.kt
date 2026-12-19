package com.musichub.backend.domain.music

import com.musichub.backend.domain.metadata.AudioMetadata
import com.musichub.backend.domain.metadata.MetadataReader
import com.musichub.backend.domain.metadata.MetadataWriter
import com.musichub.backend.domain.storage.StorageKeyBuilder
import com.musichub.backend.domain.storage.StorageObjectMetadata
import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.domain.user.User
import com.musichub.backend.domain.user.UserRepository
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.ArgumentMatchers.anyString
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.time.Duration
import java.util.Optional

class MusicFileDirectUploadTest {

    private lateinit var musicFileRepository: MusicFileRepository
    private lateinit var musicFileSummaryRepository: MusicFileSummaryRepository
    private lateinit var userRepository: UserRepository
    private lateinit var storageService: StorageService
    private lateinit var metadataReader: MetadataReader
    private lateinit var metadataWriter: MetadataWriter
    private lateinit var musicFileService: MusicFileService

    private fun anyInputStream(): InputStream {
        any(InputStream::class.java)
        return ByteArrayInputStream(ByteArray(0))
    }

    private fun anyDuration(): Duration {
        any(Duration::class.java)
        return Duration.ZERO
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
            storageKeyBuilder = StorageKeyBuilder(),
            systemMaxBytes = 10_000_000_000L,
            perUserMaxBytes = 2_000_000_000L
        )
    }

    @Test
    fun `initiateDirectUpload creates email-based storage key`() {
        val user = User(id = 5L, providerId = "Singer@Gmail.com", email = "Singer@Gmail.com")
        given(musicFileRepository.sumTotalFileSize()).willReturn(0L)
        given(musicFileRepository.sumFileSizeByUserId(5L)).willReturn(0L)
        given(userRepository.findById(5L)).willReturn(Optional.of(user))
        given(storageService.generatePresignedPutUrl(anyString(), anyString(), anyDuration()))
            .willReturn("https://r2.test.com/put")

        val result = musicFileService.initiateDirectUpload(5L, "demo.flac", "audio/flac", 1024L)

        assertTrue(result.storageKey.startsWith("users/singer@gmail.com/audio/"))
        assertTrue(result.storageKey.endsWith(".flac"))
        assertEquals("https://r2.test.com/put", result.uploadUrl)
    }

    @Test
    fun `completeDirectUpload rejects storage key owned by another user`() {
        val user = User(id = 5L, providerId = "singer@gmail.com", email = "singer@gmail.com")
        given(userRepository.findById(5L)).willReturn(Optional.of(user))

        val ex = assertThrows<IllegalArgumentException> {
            musicFileService.completeDirectUpload(5L, "users/other@gmail.com/audio/hack.mp3", "hack.mp3")
        }

        assertEquals("유효하지 않은 스토리지 키입니다.", ex.message)
        verify(storageService, never()).getMetadata(anyString())
    }

    @Test
    fun `completeDirectUpload stores artwork under email-based key`() {
        val user = User(id = 5L, providerId = "singer@gmail.com", email = "singer@gmail.com")
        val audioKey = "users/singer@gmail.com/audio/uuid-1.mp3"

        given(userRepository.findById(5L)).willReturn(Optional.of(user))
        given(storageService.getMetadata(audioKey)).willReturn(
            StorageObjectMetadata(key = audioKey, contentLength = 2048L, contentType = "audio/mpeg")
        )
        given(musicFileRepository.sumTotalFileSize()).willReturn(0L)
        given(musicFileRepository.sumFileSizeByUserId(5L)).willReturn(0L)
        given(storageService.getObject(audioKey)).willReturn(ByteArrayInputStream("audio".toByteArray()))
        given(metadataReader.read(anyInputStream(), anyString())).willReturn(
            AudioMetadata(
                title = "Track",
                artist = "Artist",
                album = null,
                year = null,
                genre = null,
                trackNumber = null,
                durationMs = null,
                artwork = byteArrayOf(1, 2, 3),
                artworkMimeType = "image/png",
                tagVersion = null
            )
        )
        given(musicFileRepository.save(any(MusicFile::class.java))).willAnswer { it.getArgument<MusicFile>(0) }

        val saved = musicFileService.completeDirectUpload(5L, audioKey, "track.mp3")

        assertEquals(audioKey, saved.storageKey)
        assertNotNull(saved.artworkStorageKey)
        assertTrue(saved.artworkStorageKey!!.startsWith("users/singer@gmail.com/artwork/"))
        assertTrue(saved.artworkStorageKey!!.endsWith(".png"))
        verify(storageService).upload(anyString(), anyInputStream(), anyLong(), anyString())
    }
}
