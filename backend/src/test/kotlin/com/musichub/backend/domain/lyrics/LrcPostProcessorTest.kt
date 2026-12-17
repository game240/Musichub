package com.musichub.backend.domain.lyrics

import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LrcPostProcessorTest {

    private val processor = LrcPostProcessor()

    @Test
    fun `mergeAlignedChunks prefers observations further from chunk edge and formats LRC`() {
        val original = listOf("First line", "Second line", "Third line")
        val observations = listOf(
            ChunkAlignmentObservation(0, 0.0, 50.0, 0, 5.2),
            ChunkAlignmentObservation(0, 0.0, 50.0, 1, 49.0), // right at edge of chunk 0
            ChunkAlignmentObservation(1, 46.0, 50.0, 1, 4.5), // 50.5s overall, closer to middle of chunk 1 -> preferred
            ChunkAlignmentObservation(1, 46.0, 50.0, 2, 12.0)
        )

        val lrc = processor.mergeAlignedChunks(original, observations, totalDurationSec = 100.0)
        assertTrue(lrc.contains("[00:05.20]First line"))
        assertTrue(lrc.contains("[00:50.50]Second line"))
        assertTrue(lrc.contains("[00:58.00]Third line"))
    }

    @Test
    fun `mergeAlignedChunks throws LrcValidationException on timestamp inversion`() {
        val original = listOf("Line 1", "Line 2", "Line 3")
        val observations = listOf(
            ChunkAlignmentObservation(0, 0.0, 50.0, 0, 20.0),
            ChunkAlignmentObservation(0, 0.0, 50.0, 1, 10.0), // inverted by 10s
            ChunkAlignmentObservation(0, 0.0, 50.0, 2, 30.0)
        )

        assertThrows(LrcValidationException::class.java) {
            processor.mergeAlignedChunks(original, observations, totalDurationSec = 60.0)
        }
    }

    @Test
    fun `mergeTranscribedChunks filters hallucinations and overlap duplicates`() {
        val observations = listOf(
            ChunkTranscriptionObservation(0, 0.0, 50.0, 10.0, "Hello world"),
            ChunkTranscriptionObservation(0, 0.0, 50.0, 47.0, "Chorus line"),
            ChunkTranscriptionObservation(1, 46.0, 50.0, 1.2, "Chorus line"), // duplicate at 47.2s
            ChunkTranscriptionObservation(1, 46.0, 50.0, 10.0, "Thank you for watching!")
        )

        val lrc = processor.mergeTranscribedChunks(observations, totalDurationSec = 100.0)
        assertTrue(lrc.contains("[00:10.00]Hello world"))
        assertTrue(lrc.contains("[00:47.00]Chorus line"))
        assertTrue(!lrc.contains("Thank you for watching"))
        assertTrue(lrc.lines().count { it.contains("Chorus line") } == 1)
    }
}
