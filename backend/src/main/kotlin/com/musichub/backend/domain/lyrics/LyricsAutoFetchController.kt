package com.musichub.backend.domain.lyrics

import com.musichub.backend.global.security.UserPrincipal
import org.springframework.http.ResponseEntity
import org.springframework.security.core.annotation.AuthenticationPrincipal
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/music-files")
class LyricsAutoFetchController(
    private val lyricsAutoFetchService: LyricsAutoFetchService
) {

    @GetMapping("/lyrics/quota")
    fun getQuota(
        @AuthenticationPrincipal user: UserPrincipal
    ): ResponseEntity<LyricsQuotaResponse> {
        return ResponseEntity.ok(lyricsAutoFetchService.getQuota(user.id))
    }

    @PostMapping("/{id}/lyrics/auto-fetch")
    fun startAutoFetch(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long,
        @RequestBody(required = false) request: LyricsAutoFetchRequest?
    ): ResponseEntity<LyricsFetchJobResponse> {
        val resolvedRequest = request ?: LyricsAutoFetchRequest()
        val result = lyricsAutoFetchService.startAutoFetch(user.id, id, resolvedRequest)
        return ResponseEntity.accepted().body(result)
    }

    @GetMapping("/{id}/lyrics/active-job")
    fun getActiveJob(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long
    ): ResponseEntity<LyricsFetchJobResponse> {
        val result = lyricsAutoFetchService.getActiveJob(user.id, id)
            ?: return ResponseEntity.noContent().build()
        return ResponseEntity.ok(result)
    }

    @GetMapping("/lyrics-jobs/{jobId}")
    fun getJobStatus(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable jobId: String
    ): ResponseEntity<LyricsFetchJobResponse> {
        return ResponseEntity.ok(lyricsAutoFetchService.getJobStatus(user.id, jobId))
    }

    @PostMapping("/lyrics-jobs/{jobId}/apply")
    fun applyJobResult(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable jobId: String
    ): ResponseEntity<LyricsFetchJobResponse> {
        return ResponseEntity.ok(lyricsAutoFetchService.applyJobResult(user.id, jobId))
    }

    @PostMapping("/lyrics-jobs/{jobId}/retry")
    fun retryJob(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable jobId: String
    ): ResponseEntity<LyricsFetchJobResponse> {
        return ResponseEntity.accepted().body(lyricsAutoFetchService.retryJob(user.id, jobId))
    }
}
