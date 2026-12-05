package com.musichub.backend.domain.extraction

import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

data class ExtractedMediaResult(
    val audioFile: File,
    val title: String?
)

enum class PostProcessStage {
    EXTRACT_AUDIO,
    METADATA,
    EMBED_THUMBNAIL
}

interface ExtractionProgressListener {
    fun onDownloadProgress(percent: Double) {}
    fun onPostProcessStage(stage: PostProcessStage) {}
}

@Component
class MediaExtractor {

    private val logger = LoggerFactory.getLogger(javaClass)

    companion object {
        internal const val TITLE_PRINT_PREFIX = "MUSICHUB_TITLE:"
        private val DOWNLOAD_PROGRESS_REGEX = Regex("""\[download]\s+(\d+(?:\.\d+)?)%""")
    }

    fun extractAudio(
        url: String,
        workDir: File,
        onProcessStarted: ((Process) -> Unit)? = null
    ): ExtractedMediaResult = extractAudio(
        url = url,
        workDir = workDir,
        progressListener = null,
        onProcessStarted = onProcessStarted
    )

    fun extractAudio(
        url: String,
        workDir: File,
        progressListener: ExtractionProgressListener?,
        onProcessStarted: ((Process) -> Unit)? = null
    ): ExtractedMediaResult {
        val outputTemplate = File(workDir, "audio.%(ext)s").absolutePath

        // yt-dlp 실행: 오디오만 추출, MP3 변환, 최고 품질, 썸네일/메타데이터 임베딩, 최대 30분 제한
        // --print는 기본적으로 --quiet을 활성화하므로 --no-quiet --newline --progress를 함께 전달해 실시간 진행률과 후처리 단계 로그를 수신
        val command = listOf(
            "yt-dlp",
            "--no-simulate",
            "--no-quiet",
            "--newline",
            "--progress",
            "--extract-audio",
            "--audio-format", "mp3",
            "--audio-quality", "0",
            "--no-playlist",
            "--embed-thumbnail",
            "--add-metadata",
            "--match-filter", "duration <= 1800",
            "--output", outputTemplate,
            "--print", "${TITLE_PRINT_PREFIX}%(title)s",
            url
        )

        val processBuilder = ProcessBuilder(command)
            .directory(workDir)

        logger.info("yt-dlp 실행 시작: url={}", url)
        val process: Process
        try {
            process = processBuilder.start()
            onProcessStarted?.invoke(process)
        } catch (e: IOException) {
            logger.error("yt-dlp 프로세스 실행 실패: {}", e.message)
            throw RuntimeException("추출 엔진(yt-dlp)을 실행할 수 없습니다. 시스템 설정을 확인해주세요: ${e.message}", e)
        }

        var titleOutput: String? = null
        var stdoutOutput = ""
        var errorOutput = ""

        try {
            val stdoutReaderThread = Thread {
                try {
                    val lines = mutableListOf<String>()
                    process.inputStream.bufferedReader().forEachLine { line ->
                        lines.add(line)
                        val parsedTitle = processStdoutLine(line, progressListener)
                        if (parsedTitle != null && titleOutput == null) {
                            titleOutput = parsedTitle
                        }
                    }
                    stdoutOutput = lines.joinToString("\n")
                    if (titleOutput == null) {
                        titleOutput = lines.firstOrNull { !it.startsWith("[") && it.isNotBlank() }
                    }
                } catch (e: Exception) {
                    logger.debug("Stdout 읽기 중 예외: {}", e.message)
                }
            }
            stdoutReaderThread.start()

            val errorReaderThread = Thread {
                try {
                    errorOutput = process.errorStream.bufferedReader().use { it.readText() }
                } catch (e: Exception) {
                    logger.debug("Stderr 읽기 중 예외: {}", e.message)
                }
            }
            errorReaderThread.start()

            val finished = process.waitFor(5, TimeUnit.MINUTES)
            stdoutReaderThread.join(1000)
            errorReaderThread.join(1000)

            if (!finished) {
                process.destroyForcibly()
                logger.error("yt-dlp 실행 타임아웃 (5분 초과)")
                throw TimeoutException("음원 추출 시간이 5분을 초과하여 작업이 취소되었습니다.")
            }

            val exitCode = process.exitValue()
            if (exitCode != 0) {
                logger.error("yt-dlp 실행 실패 (exit={}): {}", exitCode, errorOutput)
                val friendlyMessage = parseFriendlyErrorMessage(errorOutput)
                throw RuntimeException(friendlyMessage)
            }
        } catch (e: Exception) {
            if (process.isAlive) {
                process.destroyForcibly()
            }
            throw e
        }

        val generatedFile = File(workDir, "audio.mp3")
        if (!generatedFile.exists() || generatedFile.length() == 0L) {
            val combinedLogs = "$stdoutOutput\n$errorOutput"
            if (combinedLogs.contains("does not pass filter", ignoreCase = true)) {
                throw RuntimeException("재생 시간이 30분을 초과하는 영상은 추출할 수 없습니다.")
            }
            throw IllegalStateException("추출된 오디오 파일이 존재하지 않거나 빈 파일입니다.")
        }

        return ExtractedMediaResult(
            audioFile = generatedFile,
            title = titleOutput?.trim()
        )
    }

    internal fun processStdoutLine(
        rawLine: String,
        progressListener: ExtractionProgressListener?
    ): String? {
        val line = rawLine.trim()
        if (line.isEmpty()) return null

        if (line.startsWith(TITLE_PRINT_PREFIX)) {
            return line.removePrefix(TITLE_PRINT_PREFIX).trim().takeIf { it.isNotEmpty() }
        }

        if (progressListener != null) {
            val downloadMatch = DOWNLOAD_PROGRESS_REGEX.find(line)
            if (downloadMatch != null) {
                downloadMatch.groupValues[1].toDoubleOrNull()?.let { percent ->
                    progressListener.onDownloadProgress(percent.coerceIn(0.0, 100.0))
                }
                return null
            }

            when {
                line.startsWith("[ExtractAudio]") || line.startsWith("[ffmpeg]") -> {
                    progressListener.onPostProcessStage(PostProcessStage.EXTRACT_AUDIO)
                }
                line.startsWith("[Metadata]") -> {
                    progressListener.onPostProcessStage(PostProcessStage.METADATA)
                }
                line.startsWith("[ThumbnailsConvertor]") || line.startsWith("[EmbedThumbnail]") -> {
                    progressListener.onPostProcessStage(PostProcessStage.EMBED_THUMBNAIL)
                }
            }
        }

        return null
    }

    private fun parseFriendlyErrorMessage(rawError: String): String {
        return when {
            rawError.contains("does not pass filter duration", ignoreCase = true) ->
                "재생 시간이 30분을 초과하는 영상은 추출할 수 없습니다."
            rawError.contains("Private video", ignoreCase = true) ->
                "비공개 영상은 추출할 수 없습니다."
            rawError.contains("Video unavailable", ignoreCase = true) ->
                "해당 영상을 찾을 수 없거나 삭제되었습니다."
            rawError.contains("Sign in to confirm your age", ignoreCase = true) ||
            rawError.contains("Sign in if you've been granted access", ignoreCase = true) ->
                "연령 제한 또는 접근 권한이 필요한 영상입니다."
            rawError.contains("This live event will begin", ignoreCase = true) ||
            rawError.contains("is a live stream", ignoreCase = true) ->
                "라이브 스트리밍 영상은 추출할 수 없습니다."
            rawError.contains("copyright", ignoreCase = true) ->
                "저작권 제한으로 인해 추출할 수 없는 영상입니다."
            rawError.isNotBlank() ->
                "미디어 추출 실패: ${rawError.lines().lastOrNull { it.isNotBlank() } ?: rawError}"
            else -> "미디어 추출 중 알 수 없는 오류가 발생했습니다."
        }
    }
}
