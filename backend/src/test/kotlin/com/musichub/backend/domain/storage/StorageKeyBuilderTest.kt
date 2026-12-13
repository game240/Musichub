package com.musichub.backend.domain.storage

import com.musichub.backend.domain.user.User
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class StorageKeyBuilderTest {

    private val builder = StorageKeyBuilder()

    @Test
    fun `audioKey and artworkKey normalize email and extension`() {
        val user = User(id = 7L, providerId = "user@Example.COM", email = "  User+Tag@Example.COM  ")

        val audioKey = builder.audioKey(user, ".FLAC")
        val artworkKey = builder.artworkKey(user, "PNG")

        assertTrue(audioKey.startsWith("users/user+tag@example.com/audio/"))
        assertTrue(audioKey.endsWith(".flac"))
        assertTrue(artworkKey.startsWith("users/user+tag@example.com/artwork/"))
        assertTrue(artworkKey.endsWith(".png"))
    }

    @Test
    fun `userFolderFromEmail sanitizes unsafe path characters and multi-dots`() {
        val folder = builder.userFolderFromEmail("bad/../user name@test.com")

        assertFalse(folder.contains("/"))
        assertFalse(folder.contains(".."))
        assertFalse(folder.contains(" "))
        assertEquals("bad___user_name@test.com", folder)
    }

    @Test
    fun `isOwnedKey accepts email-based and legacy userId keys while rejecting others`() {
        val user = User(id = 12L, providerId = "owner@test.com", email = "owner@test.com")

        assertTrue(builder.isOwnedKey(user, "users/owner@test.com/audio/abc.mp3"))
        assertTrue(builder.isOwnedKey(user, "users/12/audio/abc.mp3"))
        assertFalse(builder.isOwnedKey(user, "users/other@test.com/audio/abc.mp3"))
        assertFalse(builder.isOwnedKey(user, "users/12/../other/audio/abc.mp3"))
        assertFalse(builder.isOwnedKey(user, ""))
    }

    @Test
    fun `rewriteLegacyKey converts legacy userId prefix to email prefix and skips already migrated keys`() {
        val user = User(id = 3L, providerId = "singer@musichub.com", email = "Singer@MusicHub.com")

        assertEquals(
            "users/singer@musichub.com/audio/track-1.mp3",
            builder.rewriteLegacyKey(user, "users/3/audio/track-1.mp3")
        )
        assertEquals(
            "users/singer@musichub.com/artwork/cover-1.jpg",
            builder.rewriteLegacyKey(user, "users/3/artwork/cover-1.jpg")
        )
        assertNull(builder.rewriteLegacyKey(user, "users/singer@musichub.com/audio/track-1.mp3"))
        assertNull(builder.rewriteLegacyKey(user, "users/999/audio/track-1.mp3"))
    }
}
