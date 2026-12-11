package com.musichub.backend.domain.extraction

import com.musichub.backend.global.security.UserPrincipal
import org.springframework.http.ResponseEntity
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.security.core.annotation.AuthenticationPrincipal
import org.springframework.web.bind.annotation.*
import java.time.Instant

data class ExtractionRequest(
    val sourceUrl: String
)

data class ExtractionJobDto(
    val id: Long,
    val sourceUrl: String,
    val status: ExtractionJobStatus,
    val progressPercent: Int,
    val attempts: Int,
    val errorMessage: String?,
    val musicFileId: Long?,
    val musicFileTitle: String?,
    val musicFileArtist: String?,
    val musicFileDurationMs: Long?,
    val startedAt: Instant?,
    val completedAt: Instant?,
    val createdAt: Instant
) {
    companion object {
        fun from(entity: ExtractionJob, progressPercent: Int = 0): ExtractionJobDto = ExtractionJobDto(
            id = entity.id,
            sourceUrl = entity.sourceUrl,
            status = entity.status,
            progressPercent = progressPercent,
            attempts = entity.attempts,
            errorMessage = entity.errorMessage,
            musicFileId = entity.musicFile?.id,
            musicFileTitle = entity.musicFile?.title,
            musicFileArtist = entity.musicFile?.artist,
            musicFileDurationMs = entity.musicFile?.durationMs,
            startedAt = entity.startedAt,
            completedAt = entity.completedAt,
            createdAt = entity.createdAt
        )
    }
}

@RestController
@RequestMapping("/api/extractions")
@PreAuthorize("hasAnyRole('ADMIN', 'DOWNLOADER')")
class ExtractionController(
    private val extractionService: ExtractionService,
    private val extractionJobRepository: ExtractionJobRepository,
    private val youTubeSearchService: YouTubeSearchService
) {

    companion object {
        private val YOUTUBE_URL_REGEX = Regex(
            "^(https?://)?(www\\.|m\\.|music\\.)?(youtube\\.com/(watch\\?v=|shorts/|embed/)|youtu\\.be/)[a-zA-Z0-9_-]+.*$",
            RegexOption.IGNORE_CASE
        )

        internal val ACTIVE_STATUSES = listOf(
            ExtractionJobStatus.PENDING,
            ExtractionJobStatus.DOWNLOADING,
            ExtractionJobStatus.CONVERTING,
            ExtractionJobStatus.UPLOADING
        )
    }

    @GetMapping("/search")
    fun searchYoutube(
        @AuthenticationPrincipal user: UserPrincipal,
        @RequestParam("q", defaultValue = "") query: String,
        @RequestParam("limit", defaultValue = "10") limit: Int
    ): ResponseEntity<List<YouTubeSearchResultDto>> {
        val results = youTubeSearchService.search(user.id, query, limit)
        return ResponseEntity.ok(results)
    }

    @PostMapping
    fun requestExtraction(
        @AuthenticationPrincipal user: UserPrincipal,
        @RequestBody request: ExtractionRequest
    ): ResponseEntity<ExtractionJobDto> {
        val trimmedUrl = request.sourceUrl.trim()
        if (trimmedUrl.isBlank()) {
            throw IllegalArgumentException("YouTube 영상 URL을 입력해주세요.")
        }
        if (!YOUTUBE_URL_REGEX.matches(trimmedUrl)) {
            throw IllegalArgumentException("올바른 YouTube 영상 URL을 입력해주세요. (예: https://www.youtube.com/watch?v=...)")
        }

        val job = extractionService.createJob(user.id, trimmedUrl)
        return ResponseEntity.accepted().body(
            ExtractionJobDto.from(job, extractionService.getProgressPercent(job))
        )
    }

    @GetMapping("/{id}")
    fun getExtractionStatus(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long
    ): ResponseEntity<ExtractionJobDto> {
        val job = extractionJobRepository.findByIdAndUserId(id, user.id)
            .orElseThrow { NoSuchElementException("추출 작업을 찾을 수 없습니다.") }

        return ResponseEntity.ok(
            ExtractionJobDto.from(job, extractionService.getProgressPercent(job))
        )
    }

    @PostMapping("/{id}/cancel")
    fun cancelExtraction(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long
    ): ResponseEntity<ExtractionJobDto> {
        val job = extractionService.cancelJob(user.id, id)
        return ResponseEntity.ok(
            ExtractionJobDto.from(job, extractionService.getProgressPercent(job))
        )
    }

    @GetMapping
    fun listMyExtractions(
        @AuthenticationPrincipal user: UserPrincipal
    ): ResponseEntity<List<ExtractionJobDto>> {
        val jobs = extractionJobRepository.findAllByUserIdOrderByCreatedAtDesc(user.id)
            .map { ExtractionJobDto.from(it, extractionService.getProgressPercent(it)) }
        return ResponseEntity.ok(jobs)
    }

    @GetMapping("/active")
    fun listActiveExtractions(
        @AuthenticationPrincipal user: UserPrincipal
    ): ResponseEntity<List<ExtractionJobDto>> {
        val jobs = extractionJobRepository.findActiveByUserIdOrderByCreatedAtDesc(user.id, ACTIVE_STATUSES)
            .map { ExtractionJobDto.from(it, extractionService.getProgressPercent(it)) }
        return ResponseEntity.ok(jobs)
    }

    @DeleteMapping("/{id}")
    fun deleteExtraction(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long
    ): ResponseEntity<Void> {
        extractionService.deleteJob(user.id, id)
        return ResponseEntity.noContent().build()
    }

    @DeleteMapping
    fun clearFinishedExtractions(
        @AuthenticationPrincipal user: UserPrincipal
    ): ResponseEntity<Map<String, Any>> {
        val deletedCount = extractionService.clearFinishedJobs(user.id)
        return ResponseEntity.ok(mapOf("deletedCount" to deletedCount))
    }
}
