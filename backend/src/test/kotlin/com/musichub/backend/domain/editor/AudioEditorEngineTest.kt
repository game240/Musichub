package com.musichub.backend.domain.editor

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.ByteArrayInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

class AudioEditorEngineTest {

    private val engine = AudioEditorEngine()

    @Test
    fun `buildFilterGraph generates trim only when gain normalize and fades are neutral`() {
        val af = engine.buildFilterGraph(
            AudioEditRenderOptions(
                startMs = 5_250L,
                endMs = 30_500L,
                gainDb = 0.0,
                normalize = false,
                fadeInMs = 0L,
                fadeOutMs = 0L
            )
        )

        assertEquals("atrim=start=5.250:end=30.500,asetpts=PTS-STARTPTS", af)
    }

    @Test
    fun `buildFilterGraph includes loudnorm gain limiter and fades in DSP order`() {
        val af = engine.buildFilterGraph(
            AudioEditRenderOptions(
                startMs = 1_000L,
                endMs = 11_000L,
                gainDb = 4.5,
                normalize = true,
                fadeInMs = 1_500L,
                fadeOutMs = 2_000L
            )
        )

        assertEquals(
            "atrim=start=1.000:end=11.000,asetpts=PTS-STARTPTS," +
                "loudnorm=I=-14:TP=-1.5:LRA=11," +
                "volume=4.50dB," +
                "alimiter=limit=0.98:attack=5:release=50," +
                "afade=t=in:st=0:d=1.500," +
                "afade=t=out:st=8.000:d=2.000",
            af
        )
    }

    @Test
    fun `buildFilterGraph omits limiter when gain is negative and normalize is false`() {
        val af = engine.buildFilterGraph(
            AudioEditRenderOptions(
                startMs = 0L,
                endMs = 10_000L,
                gainDb = -6.0,
                normalize = false
            )
        )

        assertTrue(af.contains("volume=-6.00dB"))
        assertFalse(af.contains("alimiter"))
    }

    @Test
    fun `buildCodecArgs preserves artwork stream for mp3 m4a and flac and omits for wav`() {
        val mp3Args = engine.buildCodecArgs("mp3", 44100)
        assertTrue(mp3Args.contains("libmp3lame"))
        assertTrue(mp3Args.contains("0:v?"))
        assertTrue(mp3Args.contains("-ar"))
        assertTrue(mp3Args.contains("44100"))

        val m4aArgs = engine.buildCodecArgs("M4A", 48000)
        assertTrue(m4aArgs.contains("aac"))
        assertTrue(m4aArgs.contains("+faststart"))
        assertTrue(m4aArgs.contains("0:v?"))

        val wavArgs = engine.buildCodecArgs("wav", null)
        assertTrue(wavArgs.contains("pcm_s16le"))
        assertFalse(wavArgs.contains("0:v?"))
        assertFalse(wavArgs.contains("-ar"))
    }

    @Test
    fun `computePeaksFromS16LeStream normalizes signed 16-bit PCM amplitudes to 0-1 range`() {
        val samples = shortArrayOf(
            0, 8192, -8192, 0,
            16384, -16384, 32767, -32767,
            4096, 0, 0, 0
        )
        val buffer = ByteBuffer.allocate(samples.size * 2).order(ByteOrder.LITTLE_ENDIAN)
        samples.forEach { buffer.putShort(it) }

        val peaks = engine.computePeaksFromS16LeStream(
            inputStream = ByteArrayInputStream(buffer.array()),
            sampleCount = 3,
            fineBucketSize = 1
        )

        assertEquals(3, peaks.size)
        assertEquals(0.25f, peaks[0], 0.005f)
        assertEquals(1.0f, peaks[1], 0.001f)
        assertEquals(0.125f, peaks[2], 0.005f)
    }

    @Test
    fun `computePeaksFromS16LeStream returns zeros for silent stream`() {
        val silent = ByteArray(160)
        val peaks = engine.computePeaksFromS16LeStream(
            inputStream = ByteArrayInputStream(silent),
            sampleCount = 10,
            fineBucketSize = 2
        )

        assertEquals(10, peaks.size)
        assertTrue(peaks.all { it == 0.0f })
    }
}
