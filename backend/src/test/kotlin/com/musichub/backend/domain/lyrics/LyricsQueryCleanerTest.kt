package com.musichub.backend.domain.lyrics

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LyricsQueryCleanerTest {

    private val cleaner = LyricsQueryCleaner()

    @Test
    fun `splits artist and strips noise from filename fallback`() {
        val results = cleaner.buildCandidates(
            rawTitle = "01. IU - Blueming (Official Video).mp3",
            rawArtist = null,
            fileName = "01. IU - Blueming (Official Video).mp3"
        )

        assertTrue(results.isNotEmpty())
        assertEquals(LyricsSearchQuery(artist = "IU", title = "Blueming"), results.first())
    }

    @Test
    fun `preserves explicit artist and cleans featured tags`() {
        val results = cleaner.buildCandidates(
            rawTitle = "Dandelions [Lyric Video] (feat. Someone)",
            rawArtist = "Ruth B.",
            fileName = "dandelions.mp3"
        )

        assertEquals(LyricsSearchQuery(artist = "Ruth B.", title = "Dandelions"), results.first())
    }
}
