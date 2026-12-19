package com.musichub.backend.domain.lyrics

import com.fasterxml.jackson.annotation.JsonIgnoreProperties
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.core.ParameterizedTypeReference
import org.springframework.http.HttpStatus
import org.springframework.http.client.SimpleClientHttpRequestFactory
import org.springframework.stereotype.Component
import org.springframework.web.client.HttpClientErrorException
import org.springframework.web.client.RestClient
import org.springframework.web.util.UriComponentsBuilder
import kotlin.math.abs

@JsonIgnoreProperties(ignoreUnknown = true)
data class LrclibTrackRecord(
    val id: Long? = null,
    val trackName: String? = null,
    val artistName: String? = null,
    val albumName: String? = null,
    val duration: Double? = null,
    val instrumental: Boolean? = null,
    val plainLyrics: String? = null,
    val syncedLyrics: String? = null
)

data class LrclibLookupResult(
    val record: LrclibTrackRecord,
    val syncedLyrics: String?,
    val plainLyrics: String?,
    val durationMismatched: Boolean
)

/**
 * Client for LRCLIB (https://lrclib.net/api) free lyrics & synced LRC database.
 */
@Component
class LrclibClient(
    @Value("\${musichub.lyrics.lrclib-base-url:https://lrclib.net/api}")
    private val baseUrl: String
) {
    private val logger = LoggerFactory.getLogger(javaClass)

    private val restClient: RestClient = RestClient.builder()
        .requestFactory(
            SimpleClientHttpRequestFactory().apply {
                setConnectTimeout(5_000)
                setReadTimeout(8_000)
            }
        )
        .defaultHeader("User-Agent", "Musichub/1.0 (https://dameum.cloud)")
        .build()

    companion object {
        private const val STRICT_SYNC_TOLERANCE_SEC = 4.0
        private const val SEARCH_MATCH_TOLERANCE_SEC = 6.0
    }

    fun findBestMatch(
        queries: List<LyricsSearchQuery>,
        album: String?,
        durationMs: Long?
    ): LrclibLookupResult? {
        val durationSec = durationMs?.takeIf { it > 0 }?.let { it / 1000.0 }
        var bestPlainFallback: LrclibLookupResult? = null

        for (query in queries) {
            // 1. Exact /get when both artist and title are available
            if (!query.artist.isNullOrBlank()) {
                val exact = getExact(query.title, query.artist, album, durationSec)
                val evaluated = exact?.let { evaluateRecord(it, durationSec, strictSyncTolerance = true) }
                if (evaluated != null) {
                    if (!evaluated.syncedLyrics.isNullOrBlank() && !evaluated.durationMismatched) {
                        return evaluated
                    }
                    if (bestPlainFallback == null) {
                        bestPlainFallback = evaluated
                    }
                }
            }

            // 2. Broader /search lookup
            val searchResults = search(query)
            val evaluatedSearch = pickBestFromSearch(searchResults, durationSec)
            if (evaluatedSearch != null) {
                if (!evaluatedSearch.syncedLyrics.isNullOrBlank() && !evaluatedSearch.durationMismatched) {
                    return evaluatedSearch
                }
                if (bestPlainFallback == null) {
                    bestPlainFallback = evaluatedSearch
                }
            }
        }

        return bestPlainFallback
    }

    private fun getExact(
        trackName: String,
        artistName: String,
        albumName: String?,
        durationSec: Double?
    ): LrclibTrackRecord? {
        val builder = UriComponentsBuilder.fromHttpUrl("$baseUrl/get")
            .queryParam("track_name", trackName)
            .queryParam("artist_name", artistName)
        if (!albumName.isNullOrBlank()) {
            builder.queryParam("album_name", albumName)
        }
        if (durationSec != null) {
            builder.queryParam("duration", durationSec.toInt())
        }
        val uri = builder.build().encode().toUri()

        return try {
            restClient.get()
                .uri(uri)
                .retrieve()
                .body(LrclibTrackRecord::class.java)
        } catch (e: HttpClientErrorException) {
            if (e.statusCode != HttpStatus.NOT_FOUND) {
                logger.debug("LRCLIB /get returned {}: {}", e.statusCode, e.message)
            }
            null
        } catch (e: Exception) {
            logger.warn("LRCLIB /get request failed: {}", e.message)
            null
        }
    }

    private fun search(query: LyricsSearchQuery): List<LrclibTrackRecord> {
        val builder = UriComponentsBuilder.fromHttpUrl("$baseUrl/search")
        if (!query.artist.isNullOrBlank()) {
            builder.queryParam("track_name", query.title)
                .queryParam("artist_name", query.artist)
        } else {
            builder.queryParam("q", query.title)
        }
        val uri = builder.build().encode().toUri()

        val primary = executeSearch(uri)
        if (primary.isNotEmpty() || query.artist.isNullOrBlank()) {
            return primary
        }

        // Fallback to unified q search when structured track+artist returns empty
        val qUri = UriComponentsBuilder.fromHttpUrl("$baseUrl/search")
            .queryParam("q", "${query.artist} ${query.title}")
            .build()
            .encode()
            .toUri()
        return executeSearch(qUri)
    }

    private fun executeSearch(uri: java.net.URI): List<LrclibTrackRecord> {
        return try {
            restClient.get()
                .uri(uri)
                .retrieve()
                .body(object : ParameterizedTypeReference<List<LrclibTrackRecord>>() {})
                ?: emptyList()
        } catch (e: Exception) {
            logger.warn("LRCLIB /search request failed: {}", e.message)
            emptyList()
        }
    }

    private fun pickBestFromSearch(
        records: List<LrclibTrackRecord>,
        targetDurationSec: Double?
    ): LrclibLookupResult? {
        if (records.isEmpty()) return null

        val nonInstrumental = records.filter { it.instrumental != true }
        val pool = nonInstrumental.ifEmpty { records }

        val evaluated = pool.mapNotNull { record ->
            evaluateRecord(record, targetDurationSec, strictSyncTolerance = false)
        }

        return evaluated
            .sortedWith(
                compareByDescending<LrclibLookupResult> { !it.syncedLyrics.isNullOrBlank() && !it.durationMismatched }
                    .thenByDescending { !it.plainLyrics.isNullOrBlank() || !it.syncedLyrics.isNullOrBlank() }
                    .thenBy { durationDiff(it.record.duration, targetDurationSec) }
            )
            .firstOrNull()
    }

    private fun evaluateRecord(
        record: LrclibTrackRecord,
        targetDurationSec: Double?,
        strictSyncTolerance: Boolean
    ): LrclibLookupResult? {
        val synced = record.syncedLyrics?.trim()?.takeIf { it.isNotEmpty() }
        val plain = record.plainLyrics?.trim()?.takeIf { it.isNotEmpty() }
        if (synced == null && plain == null) {
            return null
        }

        val diff = durationDiff(record.duration, targetDurationSec)
        val maxSearchDiff = if (strictSyncTolerance) STRICT_SYNC_TOLERANCE_SEC else SEARCH_MATCH_TOLERANCE_SEC

        // Reject wildly mismatched durations when no plain lyrics rescue makes sense
        if (targetDurationSec != null && record.duration != null && diff > 25.0) {
            return null
        }

        val durationMismatched = targetDurationSec != null &&
            record.duration != null &&
            diff > STRICT_SYNC_TOLERANCE_SEC

        // If duration mismatch is moderate (4s..25s), still keep plain lyrics for Pass 3 audio alignment
        val resolvedPlain = plain ?: synced?.let { stripTimestampsToPlain(it) }
        if (targetDurationSec != null && record.duration != null && diff > maxSearchDiff && synced != null) {
            return LrclibLookupResult(
                record = record,
                syncedLyrics = null,
                plainLyrics = resolvedPlain,
                durationMismatched = true
            )
        }

        return LrclibLookupResult(
            record = record,
            syncedLyrics = synced,
            plainLyrics = resolvedPlain,
            durationMismatched = durationMismatched
        )
    }

    private fun durationDiff(candidateSec: Double?, targetSec: Double?): Double {
        if (candidateSec == null || targetSec == null) return 0.0
        return abs(candidateSec - targetSec)
    }

    private fun stripTimestampsToPlain(syncedLrc: String): String {
        val tsRegex = Regex("\\[\\d{1,3}:\\d{2}(?:[.:]\\d{1,3})?]")
        val metaRegex = Regex("^\\[(ti|ar|al|au|by|length|re|ve|offset):.*]$", RegexOption.IGNORE_CASE)
        return syncedLrc.lines()
            .map { it.trim() }
            .filter { it.isNotEmpty() && !metaRegex.matches(it) }
            .map { tsRegex.replace(it, "").trim() }
            .filter { it.isNotEmpty() }
            .joinToString("\n")
    }
}
