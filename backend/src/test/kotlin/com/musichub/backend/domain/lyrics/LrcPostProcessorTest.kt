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

    @Test
    fun `mergeAlignedChunks reconciles repeated chorus lines across chunks by time order`() {
        val original = listOf(
            "Verse one a",
            "Verse one b",
            "Chorus line one",
            "Chorus line two",
            "Verse two a",
            "Verse two b",
            "Chorus line one",
            "Chorus line two"
        )
        // Chunk 0 accidentally pointed at second chorus indices (6, 7),
        // while Chunk 1 pointed at first chorus indices (2, 3).
        val observations = listOf(
            ChunkAlignmentObservation(0, 0.0, 50.0, 0, 5.0),
            ChunkAlignmentObservation(0, 0.0, 50.0, 1, 10.0),
            ChunkAlignmentObservation(0, 0.0, 50.0, 6, 18.0),
            ChunkAlignmentObservation(0, 0.0, 50.0, 7, 23.0),
            ChunkAlignmentObservation(1, 46.0, 50.0, 4, 2.0),
            ChunkAlignmentObservation(1, 46.0, 50.0, 5, 7.0),
            ChunkAlignmentObservation(1, 46.0, 50.0, 2, 14.0),
            ChunkAlignmentObservation(1, 46.0, 50.0, 3, 19.0)
        )

        val lrc = processor.mergeAlignedChunks(original, observations, totalDurationSec = 96.0)
        val lines = lrc.lines()
        assertTrue(lines.contains("[00:05.00]Verse one a"))
        assertTrue(lines.contains("[00:18.00]Chorus line one"))
        assertTrue(lines.contains("[00:48.00]Verse two a"))
        assertTrue(lines.contains("[01:00.00]Chorus line one"))
        assertTrue(lines.indexOf("[00:18.00]Chorus line one") < lines.indexOf("[00:48.00]Verse two a"))
        assertTrue(lines.indexOf("[00:53.00]Verse two b") < lines.indexOf("[01:00.00]Chorus line one"))
    }

    @Test
    fun `mergeAlignedChunks prunes minority temporal outlier when coverage stays sufficient`() {
        val original = (0 until 10).map { "Line $it" }
        val observations = listOf(
            ChunkAlignmentObservation(0, 0.0, 90.0, 0, 5.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 1, 10.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 2, 80.0), // single outlier (1 of 10 = 10% <= 20%)
            ChunkAlignmentObservation(0, 0.0, 90.0, 3, 20.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 4, 25.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 5, 30.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 6, 35.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 7, 40.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 8, 45.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 9, 50.0)
        )

        val lrc = processor.mergeAlignedChunks(original, observations, totalDurationSec = 90.0)
        assertTrue(lrc.contains("[00:05.00]Line 0"))
        assertTrue(!lrc.contains("Line 2"))
        assertTrue(lrc.contains("[00:20.00]Line 3"))
        assertTrue(lrc.contains("[00:50.00]Line 9"))
    }

    @Test
    fun `mergeAlignedChunks throws LrcValidationException when inverted ratio exceeds threshold`() {
        val original = (0 until 10).map { "Line $it" }
        val observations = listOf(
            ChunkAlignmentObservation(0, 0.0, 90.0, 0, 40.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 1, 50.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 2, 30.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 3, 20.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 4, 25.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 5, 15.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 6, 10.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 7, 60.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 8, 70.0),
            ChunkAlignmentObservation(0, 0.0, 90.0, 9, 80.0)
        )

        assertThrows(LrcValidationException::class.java) {
            processor.mergeAlignedChunks(original, observations, totalDurationSec = 90.0)
        }
    }
}
