package com.musichub.backend.domain.lyrics

import com.fasterxml.jackson.annotation.JsonIgnoreProperties
import com.fasterxml.jackson.databind.ObjectMapper
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.http.MediaType
import org.springframework.http.client.SimpleClientHttpRequestFactory
import org.springframework.stereotype.Component
import org.springframework.web.client.RestClient
import org.springframework.web.client.RestClientResponseException
import java.io.File
import java.util.Base64

@JsonIgnoreProperties(ignoreUnknown = true)
data class GeminiQueryNormalizationResponse(
    val candidates: List<GeminiQueryCandidate> = emptyList()
)

@JsonIgnoreProperties(ignoreUnknown = true)
data class GeminiQueryCandidate(
    val artist: String? = null,
    val title: String = ""
)

@JsonIgnoreProperties(ignoreUnknown = true)
data class GeminiGroundedLyricsResult(
    val found: Boolean = false,
    val instrumental: Boolean = false,
    val lines: List<String> = emptyList()
)

@JsonIgnoreProperties(ignoreUnknown = true)
data class GeminiAudioSongIdentificationResult(
    val identified: Boolean = false,
    val title: String? = null,
    val artist: String? = null,
    val searchCandidates: List<GeminiQueryCandidate> = emptyList(),
    val instrumental: Boolean = false,
    val found: Boolean = false,
    val lines: List<String> = emptyList()
)

@JsonIgnoreProperties(ignoreUnknown = true)
data class GeminiChunkAlignmentResponse(
    val lines: List<GeminiAlignedLine> = emptyList()
)

@JsonIgnoreProperties(ignoreUnknown = true)
data class GeminiAlignedLine(
    val lineIndex: Int,
    val timeSec: Double
)

@JsonIgnoreProperties(ignoreUnknown = true)
data class GeminiChunkTranscriptionResponse(
    val instrumental: Boolean = false,
    val lines: List<GeminiTranscribedLine> = emptyList()
)

@JsonIgnoreProperties(ignoreUnknown = true)
data class GeminiTranscribedLine(
    val timeSec: Double,
    val text: String = ""
)

/**
 * Gemini API REST client for query normalization, grounded lyrics retrieval, and audio chunk alignment.
 */
@Component
class GeminiLyricsClient(
    private val objectMapper: ObjectMapper,
    @Value("\${musichub.ai.gemini.api-key:}") private val apiKey: String,
    @Value("\${musichub.ai.gemini.base-url:https://generativelanguage.googleapis.com/v1beta}") private val baseUrl: String,
    @Value("\${musichub.ai.gemini.query-model:gemini-3.5-flash-lite}") private val queryModel: String,
    @Value("\${musichub.ai.gemini.audio-model:gemini-3.5-flash-lite}") private val audioModel: String
) {
    private val logger = LoggerFactory.getLogger(javaClass)

    private val restClient: RestClient = RestClient.builder()
        .requestFactory(
            SimpleClientHttpRequestFactory().apply {
                setConnectTimeout(10_000)
                setReadTimeout(45_000)
            }
        )
        .build()

    fun isConfigured(): Boolean = apiKey.isNotBlank()

    fun normalizeSearchQueries(title: String, artist: String?): List<LyricsSearchQuery> {
        ensureConfigured()
        val prompt = buildString {
            appendLine("You normalize song metadata to search an open lyrics database (LRCLIB).")
            appendLine("Given the input artist and title, return 2 to 4 likely canonical search candidates covering original script, romanization, or English/native title aliases.")
            appendLine("Do not invent unrelated songs. Return strict JSON.")
            appendLine()
            appendLine("Input artist: ${artist ?: "(unknown)"}")
            appendLine("Input title: $title")
        }

        val schema = mapOf(
            "type" to "OBJECT",
            "properties" to mapOf(
                "candidates" to mapOf(
                    "type" to "ARRAY",
                    "items" to mapOf(
                        "type" to "OBJECT",
                        "properties" to mapOf(
                            "artist" to mapOf("type" to "STRING"),
                            "title" to mapOf("type" to "STRING")
                        ),
                        "required" to listOf("title")
                    )
                )
            ),
            "required" to listOf("candidates")
        )

        val rawJson = generateJsonContent(
            model = queryModel,
            parts = listOf(mapOf("text" to prompt)),
            responseSchema = schema,
            temperature = 0.1
        )
        val parsed = parseJson(rawJson, GeminiQueryNormalizationResponse::class.java)
        return parsed.candidates
            .mapNotNull { candidate ->
                val cleanTitle = candidate.title.trim()
                if (cleanTitle.isEmpty()) null
                else LyricsSearchQuery(
                    artist = candidate.artist?.trim()?.takeIf { it.isNotEmpty() },
                    title = cleanTitle
                )
            }
            .distinct()
    }

    fun searchLyricsTextWithGrounding(
        title: String,
        artist: String?,
        durationSec: Double?
    ): GeminiGroundedLyricsResult {
        ensureConfigured()
        val prompt = buildString {
            appendLine("Find the exact original song lyrics for this track using web search.")
            appendLine("Artist: ${artist ?: "(unknown)"}")
            appendLine("Title: $title")
            if (durationSec != null) {
                appendLine("Approximate duration: ${durationSec.toInt()} seconds")
            }
            appendLine()
            appendLine("Rules:")
            appendLine("1. Return ONLY a JSON object with keys: found (boolean), instrumental (boolean), lines (array of strings).")
            appendLine("2. Each element of 'lines' must be a single singable lyric line in the song's original language in exact playback order (do NOT summarize choruses as 'repeat' or include section headers like [Chorus]).")
            appendLine("3. If you cannot verify the real lyrics with high confidence, set found=false and lines=[].")
        }

        val body = mapOf(
            "contents" to listOf(
                mapOf(
                    "role" to "user",
                    "parts" to listOf(mapOf("text" to prompt))
                )
            ),
            "tools" to listOf(
                mapOf("google_search" to emptyMap<String, Any>())
            ),
            "generationConfig" to mapOf(
                "temperature" to 0.1
            )
        )

        val responseText = callGenerateContent(audioModel, body)
        return try {
            parseJson(extractJsonBlock(responseText), GeminiGroundedLyricsResult::class.java)
        } catch (e: Exception) {
            logger.debug("Grounded lyrics JSON parse fallback failed: {}", e.message)
            GeminiGroundedLyricsResult(found = false)
        }
    }

    fun identifySongAndSearchLyricsWithAudio(
        chunkFile: File,
        hintTitle: String?,
        hintArtist: String?,
        durationSec: Double?
    ): GeminiAudioSongIdentificationResult {
        ensureConfigured()
        val encodedAudio = Base64.getEncoder().encodeToString(chunkFile.readBytes())
        val prompt = buildString {
            appendLine("Listen to this audio clip and use web search to identify the real song and verify its original lyrics.")
            appendLine("Existing metadata hints (may be missing, filenames, or wrong): artist=${hintArtist ?: "(unknown)"}, title=${hintTitle ?: "(unknown)"}")
            if (durationSec != null) {
                appendLine("Approximate total duration: ${durationSec.toInt()} seconds")
            }
            appendLine()
            appendLine("Rules:")
            appendLine("1. Listen to the sung lyrics and melody in the clip, then search the web to identify the canonical song title and artist.")
            appendLine("2. Return ONLY a strict JSON object with keys: identified (boolean), title (string or null), artist (string or null), searchCandidates (array of {artist, title}), instrumental (boolean), found (boolean), lines (array of strings).")
            appendLine("3. In 'searchCandidates', provide 1 to 3 canonical artist/title aliases (original script, romanized, or English) suitable for querying a lyrics database.")
            appendLine("4. If this track is purely instrumental with no vocals/lyrics, set instrumental=true, found=false, and lines=[].")
            appendLine("5. If you can verify the complete original singable lyrics in exact playback order, set found=true and populate 'lines' (no section headers like [Chorus], no 'repeat' summaries); otherwise set found=false and lines=[].")
        }

        val body = mapOf(
            "contents" to listOf(
                mapOf(
                    "role" to "user",
                    "parts" to listOf(
                        mapOf(
                            "inlineData" to mapOf(
                                "mimeType" to "audio/mpeg",
                                "data" to encodedAudio
                            )
                        ),
                        mapOf("text" to prompt)
                    )
                )
            ),
            "tools" to listOf(
                mapOf("google_search" to emptyMap<String, Any>())
            ),
            "generationConfig" to mapOf(
                "temperature" to 0.1
            )
        )

        val responseText = callGenerateContent(audioModel, body)
        return try {
            parseJson(extractJsonBlock(responseText), GeminiAudioSongIdentificationResult::class.java)
        } catch (e: Exception) {
            logger.debug("Audio song identification JSON parse fallback failed: {}", e.message)
            GeminiAudioSongIdentificationResult(found = false)
        }
    }

    fun alignChunkWithLyrics(
        chunkFile: File,
        chunkDurationSec: Double,
        chunkStartSec: Double,
        totalDurationSec: Double,
        numberedLines: List<Pair<Int, String>>
    ): GeminiChunkAlignmentResponse {
        ensureConfigured()
        val encodedAudio = Base64.getEncoder().encodeToString(chunkFile.readBytes())
        val firstCandidateIndex = numberedLines.firstOrNull()?.first ?: 0

        val prompt = buildString {
            appendLine("You are synchronizing song lyrics to an audio segment.")
            appendLine(
                "This audio clip covers ${"%.2f".format(chunkStartSec)}s to ${"%.2f".format(chunkStartSec + chunkDurationSec)}s " +
                    "of a ${"%.2f".format(totalDurationSec)}s song (clip local duration: ${"%.2f".format(chunkDurationSec)}s)."
            )
            appendLine("Identify ONLY the lyric lines from the candidate list below that are actually sung in this audio clip.")
            appendLine("For each sung line in this clip, return its lineIndex and the exact clip-local onset timestamp timeSec in [0.0, ${"%.2f".format(chunkDurationSec)}].")
            appendLine("Anchor timeSec tightly to when the vocalist starts singing that line. Do not guess lines that belong outside this clip.")
            appendLine("Matched lineIndex values MUST increase monotonically with timeSec in playback order.")
            if (firstCandidateIndex > 0) {
                appendLine("Candidate lines start at lineIndex $firstCandidateIndex because earlier lines appeared in prior segments.")
            }
            appendLine()
            appendLine("Candidate lyric lines:")
            for ((idx, text) in numberedLines) {
                appendLine("$idx: $text")
            }
        }

        val schema = mapOf(
            "type" to "OBJECT",
            "properties" to mapOf(
                "lines" to mapOf(
                    "type" to "ARRAY",
                    "items" to mapOf(
                        "type" to "OBJECT",
                        "properties" to mapOf(
                            "lineIndex" to mapOf("type" to "INTEGER"),
                            "timeSec" to mapOf("type" to "NUMBER")
                        ),
                        "required" to listOf("lineIndex", "timeSec")
                    )
                )
            ),
            "required" to listOf("lines")
        )

        val parts = listOf(
            mapOf(
                "inlineData" to mapOf(
                    "mimeType" to "audio/mpeg",
                    "data" to encodedAudio
                )
            ),
            mapOf("text" to prompt)
        )

        val rawJson = generateJsonContent(
            model = audioModel,
            parts = parts,
            responseSchema = schema,
            temperature = 0.0
        )
        return parseJson(rawJson, GeminiChunkAlignmentResponse::class.java)
    }

    fun transcribeAndAlignChunk(
        chunkFile: File,
        chunkDurationSec: Double,
        title: String,
        artist: String?
    ): GeminiChunkTranscriptionResponse {
        ensureConfigured()
        val encodedAudio = Base64.getEncoder().encodeToString(chunkFile.readBytes())

        val prompt = buildString {
            appendLine("Listen to this ${"%.2f".format(chunkDurationSec)}s audio segment of '${artist ?: ""} - $title'.")
            appendLine("Transcribe the sung vocal lyrics in their original language with clip-local onset timestamps timeSec in [0.0, ${"%.2f".format(chunkDurationSec)}].")
            appendLine("Rules:")
            appendLine("1. If there are no sung lyrics (only instrumental music or silence), return instrumental=true and lines=[].")
            appendLine("2. Do not fabricate filler phrases like 'Thank you for watching' during instrumental breaks.")
            appendLine("3. Keep each line concise and aligned to vocal onset.")
        }

        val schema = mapOf(
            "type" to "OBJECT",
            "properties" to mapOf(
                "instrumental" to mapOf("type" to "BOOLEAN"),
                "lines" to mapOf(
                    "type" to "ARRAY",
                    "items" to mapOf(
                        "type" to "OBJECT",
                        "properties" to mapOf(
                            "timeSec" to mapOf("type" to "NUMBER"),
                            "text" to mapOf("type" to "STRING")
                        ),
                        "required" to listOf("timeSec", "text")
                    )
                )
            ),
            "required" to listOf("instrumental", "lines")
        )

        val parts = listOf(
            mapOf(
                "inlineData" to mapOf(
                    "mimeType" to "audio/mpeg",
                    "data" to encodedAudio
                )
            ),
            mapOf("text" to prompt)
        )

        val rawJson = generateJsonContent(
            model = audioModel,
            parts = parts,
            responseSchema = schema,
            temperature = 0.0
        )
        return parseJson(rawJson, GeminiChunkTranscriptionResponse::class.java)
    }

    private fun generateJsonContent(
        model: String,
        parts: List<Map<String, Any>>,
        responseSchema: Map<String, Any>,
        temperature: Double
    ): String {
        val body = mapOf(
            "contents" to listOf(
                mapOf(
                    "role" to "user",
                    "parts" to parts
                )
            ),
            "generationConfig" to mapOf(
                "temperature" to temperature,
                "responseMimeType" to "application/json",
                "responseSchema" to responseSchema
            )
        )
        return extractJsonBlock(callGenerateContent(model, body))
    }

    private fun callGenerateContent(model: String, requestBody: Map<String, Any>): String {
        val url = "$baseUrl/models/$model:generateContent"
        val responseMap = try {
            restClient.post()
                .uri(url)
                .header("x-goog-api-key", apiKey)
                .contentType(MediaType.APPLICATION_JSON)
                .body(requestBody)
                .retrieve()
                .body(Map::class.java)
                ?: throw IllegalStateException("Gemini API 응답이 비어 있습니다.")
        } catch (ex: RestClientResponseException) {
            val statusCode = ex.statusCode.value()
            logger.warn("Gemini API call failed with HTTP {}: {}", statusCode, ex.responseBodyAsString)
            val friendlyMessage = when (statusCode) {
                503 -> "AI 서버에 일시적으로 요청이 몰려 처리하지 못했습니다 (503). 잠시 후 다시 시도해 주세요."
                429 -> "AI API 요청 한도를 초과했습니다 (429). 잠시 후 다시 시도해 주세요."
                else -> "AI API 호출에 실패했습니다 (HTTP $statusCode)."
            }
            throw IllegalStateException(friendlyMessage, ex)
        }

        val candidates = responseMap["candidates"] as? List<*>
            ?: throw IllegalStateException("Gemini API 응답에 candidates가 없습니다.")
        val firstCandidate = candidates.firstOrNull() as? Map<*, *>
            ?: throw IllegalStateException("Gemini API 후보 응답이 비어 있습니다.")
        val content = firstCandidate["content"] as? Map<*, *>
            ?: throw IllegalStateException("Gemini API 응답에 content가 없습니다.")
        val parts = content["parts"] as? List<*>
            ?: throw IllegalStateException("Gemini API 응답에 parts가 없습니다.")

        val text = parts.mapNotNull { (it as? Map<*, *>)?.get("text") as? String }
            .joinToString("")
            .trim()
        if (text.isEmpty()) {
            throw IllegalStateException("Gemini API 텍스트 응답이 비어 있습니다.")
        }
        return text
    }

    private fun <T> parseJson(raw: String, clazz: Class<T>): T {
        return objectMapper.readValue(raw, clazz)
    }

    private fun extractJsonBlock(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            return trimmed
        }
        val fencedMatch = Regex("```(?:json)?\\s*([\\s\\S]*?)```", RegexOption.IGNORE_CASE).find(trimmed)
        if (fencedMatch != null) {
            return fencedMatch.groupValues[1].trim()
        }
        val firstBrace = trimmed.indexOf('{')
        val lastBrace = trimmed.lastIndexOf('}')
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            return trimmed.substring(firstBrace, lastBrace + 1)
        }
        return trimmed
    }

    private fun ensureConfigured() {
        if (apiKey.isBlank()) {
            throw IllegalStateException("AI 가사 서비스(GEMINI_API_KEY)가 설정되지 않았습니다.")
        }
    }
}
