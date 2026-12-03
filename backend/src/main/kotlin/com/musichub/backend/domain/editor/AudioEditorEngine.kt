package com.musichub.backend.domain.editor

import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

data class AudioProbeInfo(
    val durationMs: Long,
    val sampleRate: Int?
)

data class WaveformAnalysisResult(
    val durationMs: Long,
    val peaks: List<Float>
)

data class AudioEditRenderOptions(
    val startMs: Long,
    val endMs: Long,
    val gainDb: Double = 0.0,
    val fadeInMs: Long = 0L,
    val fadeOutMs: Long = 0L
)

data class RenderedAudioResult(
    val durationMs: Long,
    val fileSize: Long
)

@Component
class AudioEditorEngine {

    private val logger = LoggerFactory.getLogger(javaClass)

    companion object {
        const val WAVEFORM_SAMPLE_RATE = 8000
        const val PROBE_TIMEOUT_SECONDS = 20L
        const val WAVEFORM_TIMEOUT_SECONDS = 30L
        const val RENDER_TIMEOUT_SECONDS = 90L
    }

    fun probeAudio(inputFile: File): AudioProbeInfo {
        val command = listOf(
            "ffprobe",
            "-v", "error",
            "-select_streams", "a:0",
            "-show_entries", "format=duration:stream=sample_rate",
            "-of", "default=noprint_wrappers=1",
            inputFile.absolutePath
        )

        val output = executeForStdout(command, PROBE_TIMEOUT_SECONDS, "오디오 정보 분석(ffprobe)")
        var durationMs: Long? = null
        var sampleRate: Int? = null

        output.lines().forEach { line ->
            val trimmed = line.trim()
            when {
                trimmed.startsWith("duration=") -> {
                    val sec = trimmed.removePrefix("duration=").toDoubleOrNull()
                    if (sec != null && sec.isFinite() && sec > 0) {
                        durationMs = (sec * 1000.0).roundToInt().toLong()
                    }
                }
                trimmed.startsWith("sample_rate=") -> {
                    val rate = trimmed.removePrefix("sample_rate=").toIntOrNull()
                    if (rate != null && rate > 0) {
                        sampleRate = rate
                    }
                }
            }
        }

        val resolvedDuration = durationMs
            ?: throw IllegalStateException("오디오 재생 길이를 확인할 수 없습니다.")

        return AudioProbeInfo(durationMs = resolvedDuration, sampleRate = sampleRate)
    }

    fun extractWaveformPeaks(inputFile: File, sampleCount: Int): WaveformAnalysisResult {
        val probeInfo = probeAudio(inputFile)
        val clampedSamples = sampleCount.coerceIn(60, 480)
        val expectedTotalSamples = max(
            clampedSamples.toLong(),
            (probeInfo.durationMs * WAVEFORM_SAMPLE_RATE) / 1000L
        )
        val fineBucketSize = max(1, (expectedTotalSamples / (clampedSamples * 10L)).toInt())

        val command = listOf(
            "ffmpeg",
            "-nostdin",
            "-v", "error",
            "-i", inputFile.absolutePath,
            "-vn",
            "-ac", "1",
            "-ar", WAVEFORM_SAMPLE_RATE.toString(),
            "-f", "s16le",
            "pipe:1"
        )

        val process = startProcess(command, "파형 분석(ffmpeg)")
        val stderrBuffer = StringBuilder()
        val stderrThread = Thread {
            try {
                stderrBuffer.append(process.errorStream.bufferedReader().use { it.readText() })
            } catch (e: Exception) {
                logger.debug("ffmpeg stderr 읽기 중 예외: {}", e.message)
            }
        }
        stderrThread.start()

        val peaks: List<Float>
        try {
            peaks = process.inputStream.use { stream ->
                computePeaksFromS16LeStream(stream, clampedSamples, fineBucketSize)
            }

            val finished = process.waitFor(WAVEFORM_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            stderrThread.join(1000)

            if (!finished) {
                process.destroyForcibly()
                throw TimeoutException("오디오 파형 분석 시간이 초과되었습니다.")
            }

            val exitCode = process.exitValue()
            if (exitCode != 0) {
                val err = stderrBuffer.toString().trim()
                logger.error("ffmpeg 파형 추출 실패 (exit={}): {}", exitCode, err)
                throw IllegalStateException("오디오 파형을 추출할 수 없습니다.")
            }
        } catch (e: Exception) {
            if (process.isAlive) {
                process.destroyForcibly()
            }
            throw e
        }

        return WaveformAnalysisResult(durationMs = probeInfo.durationMs, peaks = peaks)
    }

    fun renderEditedAudio(
        inputFile: File,
        outputFile: File,
        extension: String,
        options: AudioEditRenderOptions,
        sourceSampleRate: Int? = null
    ): RenderedAudioResult {
        val filterGraph = buildFilterGraph(options)
        val codecArgs = buildCodecArgs(extension, sourceSampleRate)

        val command = buildList {
            add("ffmpeg")
            add("-y")
            add("-nostdin")
            add("-v")
            add("error")
            add("-i")
            add(inputFile.absolutePath)
            add("-af")
            add(filterGraph)
            addAll(codecArgs)
            add(outputFile.absolutePath)
        }

        logger.info("ffmpeg 오디오 편집 시작: ext={}, af={}", extension, filterGraph)
        runFfmpegToFile(
            command = command,
            timeoutSeconds = RENDER_TIMEOUT_SECONDS,
            label = "음원 편집",
            timeoutMessage = "음원 편집 처리 시간이 초과되었습니다.",
            failureMessage = "음원 편집 처리에 실패했습니다. 지원되지 않거나 손상된 오디오 형식일 수 있습니다."
        )

        if (!outputFile.exists() || outputFile.length() == 0L) {
            throw IllegalStateException("편집된 오디오 결과 파일이 생성되지 않았습니다.")
        }

        val renderedProbe = probeAudio(outputFile)
        return RenderedAudioResult(
            durationMs = renderedProbe.durationMs,
            fileSize = outputFile.length()
        )
    }

    fun buildFilterGraph(options: AudioEditRenderOptions): String {
        val filters = mutableListOf<String>()

        val startSec = formatSeconds(options.startMs)
        val endSec = formatSeconds(options.endMs)
        filters.add("atrim=start=$startSec:end=$endSec")
        filters.add("asetpts=PTS-STARTPTS")

        if (abs(options.gainDb) > 0.001) {
            filters.add("volume=${formatDb(options.gainDb)}dB")
        }

        if (options.gainDb > 0.001) {
            filters.add("alimiter=limit=0.98:attack=5:release=50")
        }

        if (options.fadeInMs > 0L) {
            filters.add("afade=t=in:st=0:d=${formatSeconds(options.fadeInMs)}")
        }

        if (options.fadeOutMs > 0L) {
            val trimmedDurationMs = (options.endMs - options.startMs).coerceAtLeast(0L)
            val fadeOutStartMs = (trimmedDurationMs - options.fadeOutMs).coerceAtLeast(0L)
            filters.add("afade=t=out:st=${formatSeconds(fadeOutStartMs)}:d=${formatSeconds(options.fadeOutMs)}")
        }

        return filters.joinToString(",")
    }

    fun buildCodecArgs(extension: String, sourceSampleRate: Int?): List<String> {
        val normalizedExt = extension.lowercase(Locale.ROOT).trimStart('.')
        val args = mutableListOf<String>()

        when (normalizedExt) {
            "mp3" -> {
                args.addAll(listOf("-map", "0:a:0", "-map", "0:v?", "-c:v", "copy", "-map_metadata", "0"))
                args.addAll(listOf("-c:a", "libmp3lame", "-q:a", "2", "-id3v2_version", "3"))
            }
            "m4a" -> {
                args.addAll(listOf("-map", "0:a:0", "-map", "0:v?", "-c:v", "copy", "-map_metadata", "0"))
                args.addAll(listOf("-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart"))
            }
            "aac" -> {
                args.addAll(listOf("-map", "0:a:0", "-map_metadata", "0"))
                args.addAll(listOf("-c:a", "aac", "-b:a", "256k", "-f", "adts"))
            }
            "flac" -> {
                args.addAll(listOf("-map", "0:a:0", "-map", "0:v?", "-c:v", "copy", "-map_metadata", "0"))
                args.addAll(listOf("-c:a", "flac"))
            }
            "wav" -> {
                args.addAll(listOf("-map", "0:a:0", "-map_metadata", "0"))
                args.addAll(listOf("-c:a", "pcm_s16le"))
            }
            "ogg" -> {
                args.addAll(listOf("-map", "0:a:0", "-map_metadata", "0"))
                args.addAll(listOf("-c:a", "libvorbis", "-q:a", "6"))
            }
            else -> {
                args.addAll(listOf("-map", "0:a:0", "-map_metadata", "0"))
                args.addAll(listOf("-c:a", "libmp3lame", "-q:a", "2", "-id3v2_version", "3"))
            }
        }

        if (sourceSampleRate != null && sourceSampleRate > 0) {
            // Preserve original sample rate (e.g. loudnorm internally upsamples to 192kHz)
            args.addAll(listOf("-ar", sourceSampleRate.toString()))
        }

        return args
    }

    internal fun computePeaksFromS16LeStream(
        inputStream: InputStream,
        sampleCount: Int,
        fineBucketSize: Int = 64
    ): List<Float> {
        val bucketSize = fineBucketSize.coerceAtLeast(1)
        val finePeaks = ArrayList<Int>(sampleCount * 10)
        val buffer = ByteArray(8192)
        var pendingLowByte: Int? = null
        var currentPeak = 0
        var countInBucket = 0
        var globalMax = 0

        while (true) {
            val bytesRead = inputStream.read(buffer)
            if (bytesRead <= 0) break

            var idx = 0
            val pending = pendingLowByte
            if (pending != null) {
                val low = pending and 0xFF
                val high = buffer[0].toInt()
                val sample = ((high shl 8) or low).toShort().toInt()
                val amplitude = abs(sample)
                if (amplitude > currentPeak) currentPeak = amplitude
                if (amplitude > globalMax) globalMax = amplitude
                countInBucket++
                if (countInBucket >= bucketSize) {
                    finePeaks.add(currentPeak)
                    currentPeak = 0
                    countInBucket = 0
                }
                pendingLowByte = null
                idx = 1
            }

            while (idx + 1 < bytesRead) {
                val low = buffer[idx].toInt() and 0xFF
                val high = buffer[idx + 1].toInt()
                val sample = ((high shl 8) or low).toShort().toInt()
                val amplitude = abs(sample)
                if (amplitude > currentPeak) currentPeak = amplitude
                if (amplitude > globalMax) globalMax = amplitude
                countInBucket++
                if (countInBucket >= bucketSize) {
                    finePeaks.add(currentPeak)
                    currentPeak = 0
                    countInBucket = 0
                }
                idx += 2
            }

            if (idx < bytesRead) {
                pendingLowByte = buffer[idx].toInt() and 0xFF
            }
        }

        if (countInBucket > 0) {
            finePeaks.add(currentPeak)
        }

        if (finePeaks.isEmpty() || globalMax == 0) {
            return List(sampleCount) { 0.0f }
        }

        val result = ArrayList<Float>(sampleCount)
        val totalFine = finePeaks.size
        for (i in 0 until sampleCount) {
            val startIdx = (i.toLong() * totalFine / sampleCount).toInt().coerceIn(0, totalFine - 1)
            val endIdx = (((i + 1).toLong() * totalFine) / sampleCount).toInt().coerceIn(startIdx + 1, totalFine)
            var bucketMax = 0
            for (j in startIdx until endIdx) {
                if (finePeaks[j] > bucketMax) {
                    bucketMax = finePeaks[j]
                }
            }
            val normalized = bucketMax.toFloat() / globalMax.toFloat()
            val rounded = ((normalized * 1000f).roundToInt() / 1000f).coerceIn(0.0f, 1.0f)
            result.add(rounded)
        }
        return result
    }

    private fun runFfmpegToFile(
        command: List<String>,
        timeoutSeconds: Long,
        label: String,
        timeoutMessage: String,
        failureMessage: String,
        onProcessStarted: ((Process) -> Unit)? = null
    ): String {
        val process = startProcess(command, "$label(ffmpeg)", discardStdout = true)
        onProcessStarted?.invoke(process)

        var stderrOutput = ""
        val stderrThread = Thread {
            try {
                stderrOutput = process.errorStream.bufferedReader().use { it.readText() }
            } catch (e: Exception) {
                logger.debug("ffmpeg stderr 읽기 중 예외: {}", e.message)
            }
        }
        stderrThread.start()

        try {
            val finished = process.waitFor(timeoutSeconds, TimeUnit.SECONDS)
            stderrThread.join(1000)

            if (!finished) {
                process.destroyForcibly()
                throw TimeoutException(timeoutMessage)
            }

            val exitCode = process.exitValue()
            if (exitCode != 0) {
                logger.error("ffmpeg {} 실패 (exit={}): {}", label, exitCode, stderrOutput)
                throw IllegalStateException(failureMessage)
            }
            return stderrOutput
        } catch (e: Exception) {
            if (process.isAlive) {
                process.destroyForcibly()
            }
            throw e
        }
    }

    private fun startProcess(
        command: List<String>,
        label: String,
        discardStdout: Boolean = false
    ): Process {
        return try {
            val builder = ProcessBuilder(command)
            if (discardStdout) {
                builder.redirectOutput(ProcessBuilder.Redirect.DISCARD)
            }
            builder.start()
        } catch (e: IOException) {
            logger.error("{} 실행 실패: {}", label, e.message)
            throw IllegalStateException("오디오 처리 엔진($label)을 실행할 수 없습니다: ${e.message}", e)
        }
    }

    private fun executeForStdout(command: List<String>, timeoutSeconds: Long, label: String): String {
        val process = startProcess(command, label)
        var stdout = ""
        var stderr = ""

        val stdoutThread = Thread {
            try {
                stdout = process.inputStream.bufferedReader().use { it.readText() }
            } catch (e: Exception) {
                logger.debug("{} stdout 읽기 예외: {}", label, e.message)
            }
        }
        val stderrThread = Thread {
            try {
                stderr = process.errorStream.bufferedReader().use { it.readText() }
            } catch (e: Exception) {
                logger.debug("{} stderr 읽기 예외: {}", label, e.message)
            }
        }
        stdoutThread.start()
        stderrThread.start()

        try {
            val finished = process.waitFor(timeoutSeconds, TimeUnit.SECONDS)
            stdoutThread.join(1000)
            stderrThread.join(1000)

            if (!finished) {
                process.destroyForcibly()
                throw TimeoutException("$label 시간이 초과되었습니다.")
            }

            if (process.exitValue() != 0) {
                logger.error("{} 실패 (exit={}): {}", label, process.exitValue(), stderr)
                throw IllegalStateException("$label 처리에 실패했습니다.")
            }
            return stdout
        } catch (e: Exception) {
            if (process.isAlive) {
                process.destroyForcibly()
            }
            throw e
        }
    }

    private fun formatSeconds(ms: Long): String {
        return String.format(Locale.US, "%.3f", ms / 1000.0)
    }

    private fun formatDb(db: Double): String {
        return String.format(Locale.US, "%.2f", db)
    }
}
