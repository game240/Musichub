package com.musichub.backend.domain.lyrics

import com.musichub.backend.domain.editor.AudioEditorEngine
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import java.io.File
import java.io.IOException
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

data class AudioChunk(
    val index: Int,
    val file: File,
    val startSec: Double,
    val durationSec: Double
)

data class ChunkedAudioResult(
    val totalDurationSec: Double,
    val chunks: List<AudioChunk>
)

/**
 * Transcodes source audio into lightweight 16kHz mono MP3 and splits it into overlapping chunks for alignment.
 */
@Component
class AudioChunker(
    private val audioEditorEngine: AudioEditorEngine
) {
    private val logger = LoggerFactory.getLogger(javaClass)

    companion object {
        private const val TRANSCODE_TIMEOUT_SEC = 60L
        private const val SPLIT_TIMEOUT_SEC = 30L
        private const val DEFAULT_CHUNK_SEC = 50.0
        private const val DEFAULT_OVERLAP_SEC = 4.0
        private const val SINGLE_CHUNK_THRESHOLD_SEC = 56.0
    }

    fun prepareChunks(
        sourceFile: File,
        workDir: File,
        chunkLengthSec: Double = DEFAULT_CHUNK_SEC,
        overlapSec: Double = DEFAULT_OVERLAP_SEC
    ): ChunkedAudioResult {
        val probeInfo = audioEditorEngine.probeAudio(sourceFile)
        val totalDurationSec = probeInfo.durationMs / 1000.0

        val transcodedFile = File(workDir, "transcoded.mp3")
        transcodeToLightweightMp3(sourceFile, transcodedFile)

        if (totalDurationSec <= chunkLengthSec + 6.0 || totalDurationSec <= SINGLE_CHUNK_THRESHOLD_SEC && chunkLengthSec >= DEFAULT_CHUNK_SEC) {
            return ChunkedAudioResult(
                totalDurationSec = totalDurationSec,
                chunks = listOf(
                    AudioChunk(
                        index = 0,
                        file = transcodedFile,
                        startSec = 0.0,
                        durationSec = totalDurationSec
                    )
                )
            )
        }

        val strideSec = (chunkLengthSec - overlapSec).coerceAtLeast(15.0)
        val chunks = mutableListOf<AudioChunk>()
        var startSec = 0.0
        var index = 0

        while (startSec < totalDurationSec - 1.0) {
            val remaining = totalDurationSec - startSec
            val targetDuration = if (remaining <= chunkLengthSec + 4.0) remaining else chunkLengthSec
            val chunkFile = File(workDir, "chunk_%02d.mp3".format(index))
            sliceChunk(transcodedFile, chunkFile, startSec, targetDuration)
            chunks.add(
                AudioChunk(
                    index = index,
                    file = chunkFile,
                    startSec = startSec,
                    durationSec = targetDuration
                )
            )
            if (startSec + targetDuration >= totalDurationSec - 0.5) {
                break
            }
            startSec += strideSec
            index++
        }

        return ChunkedAudioResult(totalDurationSec = totalDurationSec, chunks = chunks)
    }

    private fun transcodeToLightweightMp3(inputFile: File, outputFile: File) {
        val command = listOf(
            "ffmpeg",
            "-nostdin",
            "-v", "error",
            "-y",
            "-i", inputFile.absolutePath,
            "-vn",
            "-ac", "1",
            "-ar", "16000",
            "-c:a", "libmp3lame",
            "-b:a", "32k",
            outputFile.absolutePath
        )
        runFfmpeg(command, TRANSCODE_TIMEOUT_SEC, "오디오 경량 변환")
    }

    private fun sliceChunk(inputFile: File, outputFile: File, startSec: Double, durationSec: Double) {
        val command = listOf(
            "ffmpeg",
            "-nostdin",
            "-v", "error",
            "-y",
            "-i", inputFile.absolutePath,
            "-ss", String.format(Locale.US, "%.3f", startSec),
            "-t", String.format(Locale.US, "%.3f", durationSec),
            "-c:a", "libmp3lame",
            "-b:a", "32k",
            outputFile.absolutePath
        )
        runFfmpeg(command, SPLIT_TIMEOUT_SEC, "오디오 청크 분할")
    }

    private fun runFfmpeg(command: List<String>, timeoutSeconds: Long, label: String) {
        val process = try {
            ProcessBuilder(command)
                .redirectErrorStream(true)
                .start()
        } catch (e: IOException) {
            throw IllegalStateException("$label 실행에 실패했습니다: ${e.message}", e)
        }

        val output = process.inputStream.bufferedReader().use { it.readText() }
        val finished = process.waitFor(timeoutSeconds, TimeUnit.SECONDS)
        if (!finished) {
            process.destroyForcibly()
            throw TimeoutException("$label 작업이 제한 시간(${timeoutSeconds}초)을 초과했습니다.")
        }
        val exitCode = process.exitValue()
        if (exitCode != 0) {
            logger.warn("{} 실패 (exit={}): {}", label, exitCode, output.take(500))
            throw IllegalStateException("$label 처리 중 오류가 발생했습니다.")
        }
    }
}
