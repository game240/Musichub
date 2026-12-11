package com.musichub.backend.domain.extraction

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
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

data class YouTubeSearchResultDto(
    val videoId: String,
    val title: String,
    val channel: String?,
    val durationSeconds: Long?,
    val thumbnailUrl: String?,
    val url: String,
    val isLive: Boolean = false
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
    private val objectMapper = jacksonObjectMapper()

    companion object {
        internal const val TITLE_PRINT_PREFIX = "MUSICHUB_TITLE:"
        private const val SEARCH_TIMEOUT_SECONDS = 20L
        private const val EXTRACT_TIMEOUT_MINUTES = 5L
        private val DOWNLOAD_PROGRESS_REGEX = Regex("""\[download]\s+(\d+(?:\.\d+)?)%""")
    }

    private data class ProcessExecutionResult(
        val exitCode: Int,
        val stdout: String,
        val stderr: String
    )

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

        logger.info("yt-dlp 실행 시작: url={}", url)
        var titleOutput: String? = null
        val stdoutLines = mutableListOf<String>()

        val result = executeYtDlp(
            command = command,
            workDir = workDir,
            timeoutValue = EXTRACT_TIMEOUT_MINUTES,
            timeoutUnit = TimeUnit.MINUTES,
            timeoutMessage = "음원 추출 시간이 5분을 초과하여 작업이 취소되었습니다.",
            onProcessStarted = onProcessStarted,
            onStdoutLine = { line ->
                stdoutLines.add(line)
                val parsedTitle = processStdoutLine(line, progressListener)
                if (parsedTitle != null && titleOutput == null) {
                    titleOutput = parsedTitle
                }
            }
        )

        if (titleOutput == null) {
            titleOutput = stdoutLines.firstOrNull { !it.startsWith("[") && it.isNotBlank() }
        }

        if (result.exitCode != 0) {
            logger.error("yt-dlp 실행 실패 (exit={}): {}", result.exitCode, result.stderr)
            val friendlyMessage = parseFriendlyErrorMessage(result.stderr)
            throw RuntimeException(friendlyMessage)
        }

        val generatedFile = File(workDir, "audio.mp3")
        if (!generatedFile.exists() || generatedFile.length() == 0L) {
            val combinedLogs = "${result.stdout}\n${result.stderr}"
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

    fun searchVideos(query: String, limit: Int = 10): List<YouTubeSearchResultDto> {
        val boundedLimit = limit.coerceIn(1, 10)
        val sanitizedQuery = query.trim().replace(Regex("\\s+"), " ")
        val command = listOf(
            "yt-dlp",
            "--flat-playlist",
            "--dump-single-json",
            "--no-warnings",
            "--skip-download",
            "ytsearch$boundedLimit:$sanitizedQuery"
        )

        logger.info("yt-dlp 검색 실행: query={}, limit={}", sanitizedQuery, boundedLimit)
        val result = executeYtDlp(
            command = command,
            workDir = null,
            timeoutValue = SEARCH_TIMEOUT_SECONDS,
            timeoutUnit = TimeUnit.SECONDS,
            timeoutMessage = "YouTube 검색 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요."
        )

        if (result.exitCode != 0) {
            logger.warn("yt-dlp 검색 실패 (exit={}): {}", result.exitCode, result.stderr)
            throw RuntimeException(parseFriendlySearchErrorMessage(result.stderr))
        }

        return parseSearchResultsJson(result.stdout)
    }

    internal fun parseSearchResultsJson(jsonOutput: String): List<YouTubeSearchResultDto> {
        if (jsonOutput.isBlank()) return emptyList()

        val root = try {
            objectMapper.readTree(jsonOutput)
        } catch (e: Exception) {
            logger.warn("yt-dlp 검색 결과 JSON 파싱 실패: {}", e.message)
            return emptyList()
        }

        val entriesNode = root.path("entries")
        if (!entriesNode.isArray) return emptyList()

        val results = mutableListOf<YouTubeSearchResultDto>()
        for (entry in entriesNode) {
            val ieKey = entry.path("ie_key").asText("")
            val entryType = entry.path("_type").asText("")
            if (ieKey.equals("YoutubeTab", ignoreCase = true) || entryType.equals("playlist", ignoreCase = true)) {
                continue
            }

            val videoId = entry.path("id").asText("").trim()
            val title = entry.path("title").asText("").trim()
            if (videoId.isEmpty() || title.isEmpty()) {
                continue
            }

            val rawUrl = entry.path("webpage_url").asText("").ifBlank { entry.path("url").asText("") }
            if (rawUrl.contains("/channel/") || rawUrl.contains("/@") || rawUrl.contains("/playlist")) {
                continue
            }

            val channel = entry.path("channel").asText("").trim()
                .ifEmpty { entry.path("uploader").asText("").trim() }
                .ifEmpty { null }

            val durationNode = entry.path("duration")
            val durationSeconds = if (durationNode.isNumber) {
                durationNode.asDouble().toLong().coerceAtLeast(0L)
            } else {
                null
            }

            val liveStatus = entry.path("live_status").asText("").trim()
            val isLive = entry.path("is_live").asBoolean(false) ||
                liveStatus.equals("is_live", ignoreCase = true) ||
                liveStatus.equals("is_upcoming", ignoreCase = true)

            results.add(
                YouTubeSearchResultDto(
                    videoId = videoId,
                    title = title,
                    channel = channel,
                    durationSeconds = durationSeconds,
                    thumbnailUrl = extractBestThumbnailUrl(entry, videoId),
                    url = "https://www.youtube.com/watch?v=$videoId",
                    isLive = isLive
                )
            )
        }
        return results
    }

    private fun extractBestThumbnailUrl(entry: JsonNode, videoId: String): String {
        val thumbnails = entry.path("thumbnails")
        if (thumbnails.isArray) {
            val bestFromArray = thumbnails
                .mapNotNull { it.path("url").asText("").trim().takeIf(::isHttpUrl) }
                .lastOrNull()
            if (bestFromArray != null) {
                return bestFromArray
            }
        }

        val singleThumbnail = entry.path("thumbnail").asText("").trim()
        if (isHttpUrl(singleThumbnail)) {
            return singleThumbnail
        }

        return "https://i.ytimg.com/vi/$videoId/hqdefault.jpg"
    }

    private fun isHttpUrl(value: String): Boolean {
        return value.startsWith("https://", ignoreCase = true) || value.startsWith("http://", ignoreCase = true)
    }

    private fun executeYtDlp(
        command: List<String>,
        workDir: File?,
        timeoutValue: Long,
        timeoutUnit: TimeUnit,
        timeoutMessage: String,
        onProcessStarted: ((Process) -> Unit)? = null,
        onStdoutLine: ((String) -> Unit)? = null
    ): ProcessExecutionResult {
        val processBuilder = ProcessBuilder(command)
        if (workDir != null) {
            processBuilder.directory(workDir)
        }

        val process: Process
        try {
            process = processBuilder.start()
            onProcessStarted?.invoke(process)
        } catch (e: IOException) {
            logger.error("yt-dlp 프로세스 실행 실패: {}", e.message)
            throw RuntimeException("추출 엔진(yt-dlp)을 실행할 수 없습니다. 시스템 설정을 확인해주세요: ${e.message}", e)
        }

        var stdoutOutput = ""
        var errorOutput = ""

        try {
            val stdoutReaderThread = Thread {
                try {
                    if (onStdoutLine != null) {
                        val lines = mutableListOf<String>()
                        process.inputStream.bufferedReader().forEachLine { line ->
                            lines.add(line)
                            onStdoutLine(line)
                        }
                        stdoutOutput = lines.joinToString("\n")
                    } else {
                        stdoutOutput = process.inputStream.bufferedReader().use { it.readText() }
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

            val finished = process.waitFor(timeoutValue, timeoutUnit)
            if (!finished) {
                process.destroyForcibly()
                stdoutReaderThread.join(1000)
                errorReaderThread.join(1000)
                logger.error("yt-dlp 실행 타임아웃 ({} {})", timeoutValue, timeoutUnit)
                throw TimeoutException(timeoutMessage)
            }

            stdoutReaderThread.join(1000)
            errorReaderThread.join(1000)

            return ProcessExecutionResult(
                exitCode = process.exitValue(),
                stdout = stdoutOutput,
                stderr = errorOutput
            )
        } catch (e: Exception) {
            if (process.isAlive) {
                process.destroyForcibly()
            }
            throw e
        }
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

    private fun parseFriendlySearchErrorMessage(rawError: String): String {
        return when {
            rawError.contains("Sign in to confirm", ignoreCase = true) ||
            rawError.contains("429", ignoreCase = true) ||
            rawError.contains("Too Many Requests", ignoreCase = true) ->
                "YouTube 요청 제한이 발생했습니다. 잠시 후 다시 시도하거나 영상 URL을 직접 입력해주세요."
            else -> "YouTube 검색 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요."
        }
    }
}
