package com.musichub.backend.domain.lyrics

import org.springframework.stereotype.Component

data class LyricsSearchQuery(
    val artist: String?,
    val title: String
)

/**
 * Normalizes raw song metadata and filename fallbacks into clean search query candidates.
 */
@Component
class LyricsQueryCleaner {

    private val audioExtRegex = Regex("\\.(mp3|flac|wav|m4a|ogg|aac|opus|wma)$", RegexOption.IGNORE_CASE)
    private val leadingTrackNumRegex = Regex("^\\d{1,3}\\s*[.\\-)]\\s*")
    private val bracketNoiseRegex = Regex(
        "\\s*[\\[(][^\\])]*(official|audio|video|mv|m/v|lyric|lyrics|visualizer|live|remaster|remastered|hd|hq|4k|ver\\.?|version|explicit|clean|inst\\.?|instrumental|feat\\.?|ft\\.?)[^\\])]*[\\])]",
        RegexOption.IGNORE_CASE
    )
    private val featSuffixRegex = Regex("\\s+(feat\\.?|ft\\.?)\\s+.*$", RegexOption.IGNORE_CASE)
    private val multiSpaceRegex = Regex("\\s{2,}")

    fun buildCandidates(rawTitle: String?, rawArtist: String?, fileName: String?): List<LyricsSearchQuery> {
        val seedTitle = rawTitle?.trim()?.takeIf { it.isNotEmpty() }
            ?: fileName?.trim()?.takeIf { it.isNotEmpty() }
            ?: return emptyList()

        val initialArtist = rawArtist?.trim()?.takeIf { it.isNotEmpty() }
        val candidates = linkedSetOf<LyricsSearchQuery>()

        val strippedTitle = stripFileNoise(seedTitle)
        val cleanedArtist = initialArtist?.let { stripArtistNoise(it) }

        // If artist is missing and title contains "Artist - Title", split it as an extra candidate
        if (cleanedArtist == null && strippedTitle.contains(" - ")) {
            val parts = strippedTitle.split(" - ", limit = 2)
            val parsedArtist = stripArtistNoise(parts[0])
            val parsedTitle = stripTitleOnly(parts[1])
            if (parsedArtist.isNotBlank() && parsedTitle.isNotBlank()) {
                candidates.add(LyricsSearchQuery(artist = parsedArtist, title = parsedTitle))
            }
        }

        val cleanTitle = stripTitleOnly(strippedTitle)
        if (cleanTitle.isNotBlank()) {
            candidates.add(LyricsSearchQuery(artist = cleanedArtist, title = cleanTitle))
        }

        // Keep original non-noise-stripped query as secondary fallback when different
        val rawCleanTitle = audioExtRegex.replace(seedTitle, "").trim()
        if (rawCleanTitle.isNotBlank()) {
            candidates.add(LyricsSearchQuery(artist = initialArtist, title = rawCleanTitle))
        }

        return candidates.toList()
    }

    private fun stripFileNoise(input: String): String {
        var s = audioExtRegex.replace(input.trim(), "")
        s = leadingTrackNumRegex.replace(s, "")
        return multiSpaceRegex.replace(s, " ").trim()
    }

    private fun stripTitleOnly(input: String): String {
        var s = bracketNoiseRegex.replace(input, "")
        s = featSuffixRegex.replace(s, "")
        return multiSpaceRegex.replace(s, " ").trim()
    }

    private fun stripArtistNoise(input: String): String {
        val s = featSuffixRegex.replace(input.trim(), "")
        return multiSpaceRegex.replace(s, " ").trim()
    }
}
