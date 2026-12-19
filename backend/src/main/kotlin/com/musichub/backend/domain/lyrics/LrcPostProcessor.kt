package com.musichub.backend.domain.lyrics

import org.springframework.stereotype.Component
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

data class TimedLyricLine(
    val timeSec: Double,
    val text: String
)

data class ChunkAlignmentObservation(
    val chunkIndex: Int,
    val chunkStartSec: Double,
    val chunkDurationSec: Double,
    val lineIndex: Int,
    val localTimeSec: Double
)

data class ChunkTranscriptionObservation(
    val chunkIndex: Int,
    val chunkStartSec: Double,
    val chunkDurationSec: Double,
    val localTimeSec: Double,
    val text: String
)

class LrcValidationException(message: String) : IllegalStateException(message)

/**
 * Merges chunked AI alignment/transcription outputs, validates timeline sanity, and formats standard LRC.
 */
@Component
class LrcPostProcessor {

    companion object {
        private const val MAX_COLLAPSED_LINES = 4
        private const val MAX_CONSECUTIVE_DUPLICATE_TEXT = 4
        private const val MIN_COVERAGE_RATIO = 0.45
        private const val INVERSION_TOLERANCE_SEC = 0.6
        private const val OVERLAP_SAME_LINE_TOLERANCE_SEC = 8.0
        private const val MIN_LINES_FOR_OUTLIER_PRUNING = 8
        private const val MAX_PRUNED_OUTLIER_RATIO = 0.20

        private val HALLUCINATION_PHRASES = listOf(
            "thank you for watching",
            "thanks for watching",
            "subscribe",
            "please subscribe",
            "시청해주셔서 감사합니다",
            "시청해 주셔서 감사합니다",
            "구독과 좋아요"
        )
    }

    fun mergeAlignedChunks(
        originalLines: List<String>,
        observations: List<ChunkAlignmentObservation>,
        totalDurationSec: Double
    ): String {
        val cleanLines = originalLines.map { it.trim() }.filter { it.isNotEmpty() }
        if (cleanLines.isEmpty()) {
            throw LrcValidationException("정렬할 가사 줄이 비어 있습니다.")
        }

        val bestByLine = reconcileObservationsByTime(cleanLines, observations, totalDurationSec)

        val minRequired = if (cleanLines.size >= 4) max(2, (cleanLines.size * MIN_COVERAGE_RATIO).toInt()) else 1
        if (bestByLine.size < minRequired) {
            throw LrcValidationException("정렬된 가사 줄 수가 너무 적습니다 (${bestByLine.size}/${cleanLines.size}).")
        }

        val sortedEntries = bestByLine.entries.sortedBy { it.key }
        var inversions = 0
        for (i in 1 until sortedEntries.size) {
            val prevTime = sortedEntries[i - 1].value.first
            val currTime = sortedEntries[i].value.first
            if (currTime < prevTime - INVERSION_TOLERANCE_SEC) {
                inversions++
            }
        }

        val resolvedEntries = if (inversions > 0) {
            val pruned = if (cleanLines.size >= MIN_LINES_FOR_OUTLIER_PRUNING) {
                pruneMinorityInversions(sortedEntries, minRequired)
            } else {
                null
            }
            pruned ?: throw LrcValidationException("가사 타임스탬프 순서가 역전되었습니다 (역전 횟수: $inversions).")
        } else {
            sortedEntries
        }

        // Enforce strictly non-decreasing order for tiny <= 0.6s jitter
        val resultLines = mutableListOf<TimedLyricLine>()
        var lastTime = 0.0
        for (entry in resolvedEntries) {
            val resolvedTime = max(lastTime, entry.value.first)
            lastTime = resolvedTime
            resultLines.add(TimedLyricLine(timeSec = resolvedTime, text = cleanLines[entry.key]))
        }

        validateTimelineQuality(resultLines, totalDurationSec)
        return formatLrc(resultLines)
    }

    private fun reconcileObservationsByTime(
        cleanLines: List<String>,
        observations: List<ChunkAlignmentObservation>,
        totalDurationSec: Double
    ): MutableMap<Int, Pair<Double, Double>> {
        val normalizedByLine = cleanLines.map(::normalizeForCompare)
        val validTimed = observations.mapNotNull { obs ->
            if (obs.lineIndex !in cleanLines.indices) return@mapNotNull null
            if (!obs.localTimeSec.isFinite() || obs.localTimeSec < -0.5 || obs.localTimeSec > obs.chunkDurationSec + 0.8) {
                return@mapNotNull null
            }
            val clampedLocal = obs.localTimeSec.coerceIn(0.0, obs.chunkDurationSec)
            val absTime = (obs.chunkStartSec + clampedLocal).coerceIn(0.0, totalDurationSec)
            val edgeDist = min(clampedLocal, obs.chunkDurationSec - clampedLocal)
            Triple(obs.lineIndex, absTime, edgeDist)
        }.sortedWith(compareBy<Triple<Int, Double, Double>> { it.second }.thenByDescending { it.third })

        val bestByLine = mutableMapOf<Int, Pair<Double, Double>>()
        var cursorIdx = -1

        for ((origIdx, absTime, edgeDist) in validTimed) {
            val existingOrig = bestByLine[origIdx]
            val isOverlapReobservation = existingOrig != null &&
                abs(existingOrig.first - absTime) <= OVERLAP_SAME_LINE_TOLERANCE_SEC
            val origNorm = normalizedByLine[origIdx]

            val targetIdx = when {
                isOverlapReobservation -> origIdx
                origIdx < cursorIdx - 2 -> {
                    val forwardCandidate = (max(0, cursorIdx - 1) until cleanLines.size).firstOrNull { candIdx ->
                        if (normalizedByLine[candIdx] != origNorm) return@firstOrNull false
                        val existingCand = bestByLine[candIdx]
                        existingCand == null || abs(existingCand.first - absTime) <= OVERLAP_SAME_LINE_TOLERANCE_SEC
                    }
                    forwardCandidate ?: origIdx
                }
                origIdx > cursorIdx + 1 -> {
                    val earlierCandidate = (cursorIdx + 1 until origIdx).firstOrNull { candIdx ->
                        normalizedByLine[candIdx] == origNorm && bestByLine[candIdx] == null
                    }
                    earlierCandidate ?: origIdx
                }
                else -> origIdx
            }

            val existing = bestByLine[targetIdx]
            if (existing == null || (abs(existing.first - absTime) <= OVERLAP_SAME_LINE_TOLERANCE_SEC && edgeDist > existing.second)) {
                bestByLine[targetIdx] = absTime to edgeDist
            }
            cursorIdx = max(cursorIdx, targetIdx)
        }

        return bestByLine
    }

    private fun pruneMinorityInversions(
        sortedEntries: List<Map.Entry<Int, Pair<Double, Double>>>,
        minRequired: Int
    ): List<Map.Entry<Int, Pair<Double, Double>>>? {
        val n = sortedEntries.size
        if (n < minRequired) return null

        val dpLen = IntArray(n) { 1 }
        val dpPrev = IntArray(n) { -1 }
        val chainEndTime = DoubleArray(n) { sortedEntries[it].value.first }

        for (i in 0 until n) {
            val rawCurr = sortedEntries[i].value.first
            for (j in 0 until i) {
                if (rawCurr >= chainEndTime[j] - INVERSION_TOLERANCE_SEC && dpLen[j] + 1 > dpLen[i]) {
                    dpLen[i] = dpLen[j] + 1
                    dpPrev[i] = j
                    chainEndTime[i] = max(chainEndTime[j], rawCurr)
                }
            }
        }

        var bestEnd = 0
        for (i in 1 until n) {
            if (dpLen[i] > dpLen[bestEnd]) {
                bestEnd = i
            }
        }

        val keptCount = dpLen[bestEnd]
        val removedCount = n - keptCount
        val maxAllowedRemoved = max(2, (n * MAX_PRUNED_OUTLIER_RATIO).toInt())
        if (keptCount < minRequired || removedCount > maxAllowedRemoved) {
            return null
        }

        val kept = ArrayList<Map.Entry<Int, Pair<Double, Double>>>(keptCount)
        var cur = bestEnd
        while (cur != -1) {
            kept.add(sortedEntries[cur])
            cur = dpPrev[cur]
        }
        kept.reverse()
        return kept
    }

    fun mergeTranscribedChunks(
        observations: List<ChunkTranscriptionObservation>,
        totalDurationSec: Double
    ): String {
        val candidateLines = observations
            .mapNotNull { obs ->
                val text = obs.text.trim()
                if (text.isEmpty() || isLikelyHallucination(text)) return@mapNotNull null
                if (!obs.localTimeSec.isFinite() || obs.localTimeSec < -0.5 || obs.localTimeSec > obs.chunkDurationSec + 0.8) {
                    return@mapNotNull null
                }
                val clampedLocal = obs.localTimeSec.coerceIn(0.0, obs.chunkDurationSec)
                val absTime = (obs.chunkStartSec + clampedLocal).coerceIn(0.0, totalDurationSec)
                TimedLyricLine(timeSec = absTime, text = text)
            }
            .sortedBy { it.timeSec }

        if (candidateLines.isEmpty()) {
            throw LrcValidationException("오디오에서 유효한 보컬 가사를 감지하지 못했습니다.")
        }

        // Deduplicate lines captured twice in overlapping chunk boundaries
        val deduplicated = mutableListOf<TimedLyricLine>()
        for (line in candidateLines) {
            val prev = deduplicated.lastOrNull()
            if (prev != null && abs(line.timeSec - prev.timeSec) <= 3.5 && normalizeForCompare(line.text) == normalizeForCompare(prev.text)) {
                continue
            }
            deduplicated.add(line)
        }

        validateTimelineQuality(deduplicated, totalDurationSec)
        return formatLrc(deduplicated)
    }

    fun formatLrc(lines: List<TimedLyricLine>): String {
        val sb = StringBuilder()
        sb.appendLine("[by:Musichub AI]")
        for (line in lines) {
            sb.append(formatTimestamp(line.timeSec))
            sb.appendLine(line.text.trim())
        }
        return sb.toString().trimEnd()
    }

    private fun validateTimelineQuality(lines: List<TimedLyricLine>, totalDurationSec: Double) {
        if (lines.isEmpty()) {
            throw LrcValidationException("생성된 가사 줄이 없습니다.")
        }

        for (line in lines) {
            if (!line.timeSec.isFinite() || line.timeSec < 0.0 || line.timeSec > totalDurationSec + 1.5) {
                throw LrcValidationException("곡 길이 범위를 벗어난 타임스탬프가 포함되었습니다.")
            }
        }

        var collapsedCount = 1
        var duplicateTextCount = 1
        for (i in 1 until lines.size) {
            if (abs(lines[i].timeSec - lines[i - 1].timeSec) < 0.05) {
                collapsedCount++
                if (collapsedCount > MAX_COLLAPSED_LINES) {
                    throw LrcValidationException("동일 시각에 과도한 가사 줄이 몰렸습니다.")
                }
            } else {
                collapsedCount = 1
            }

            if (normalizeForCompare(lines[i].text) == normalizeForCompare(lines[i - 1].text)) {
                duplicateTextCount++
                if (duplicateTextCount > MAX_CONSECUTIVE_DUPLICATE_TEXT) {
                    throw LrcValidationException("동일한 가사 문구가 비정상적으로 반복되었습니다.")
                }
            } else {
                duplicateTextCount = 1
            }
        }
    }

    private fun formatTimestamp(timeSec: Double): String {
        val totalCentis = kotlin.math.round(max(0.0, timeSec) * 100.0).toLong()
        val minutes = totalCentis / 6000
        val seconds = (totalCentis % 6000) / 100
        val centis = totalCentis % 100
        return String.format(Locale.US, "[%02d:%02d.%02d]", minutes, seconds, centis)
    }

    private fun isLikelyHallucination(text: String): Boolean {
        val normalized = text.lowercase(Locale.ROOT).trim()
        return HALLUCINATION_PHRASES.any { normalized == it || normalized.contains(it) && normalized.length <= it.length + 6 }
    }

    private fun normalizeForCompare(text: String): String {
        return text.lowercase(Locale.ROOT).replace(Regex("[^\\p{L}\\p{N}]"), "")
    }
}
