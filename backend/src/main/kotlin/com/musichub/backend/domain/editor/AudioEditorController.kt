package com.musichub.backend.domain.editor

import com.musichub.backend.global.security.UserPrincipal
import org.springframework.http.ResponseEntity
import org.springframework.security.core.annotation.AuthenticationPrincipal
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/music-files")
class AudioEditorController(
    private val audioEditorService: AudioEditorService
) {

    @GetMapping("/{id}/preview")
    fun getPreview(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long
    ): ResponseEntity<AudioPreviewResponse> {
        val result = audioEditorService.getPreviewUrl(user.id, id)
        return ResponseEntity.ok(result)
    }

    @GetMapping("/{id}/waveform")
    fun getWaveform(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long,
        @RequestParam(defaultValue = "240") samples: Int
    ): ResponseEntity<WaveformResponse> {
        val result = audioEditorService.getWaveform(user.id, id, samples)
        return ResponseEntity.ok(result)
    }

    @PostMapping("/{id}/edit")
    fun editAudio(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long,
        @RequestBody request: AudioEditRequest
    ): ResponseEntity<AudioEditJobResponse> {
        val result = audioEditorService.startEditJob(user.id, id, request)
        return ResponseEntity.accepted().body(result)
    }

    @GetMapping("/edit-jobs/{jobId}")
    fun getEditJobStatus(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable jobId: String
    ): ResponseEntity<AudioEditJobResponse> {
        val result = audioEditorService.getEditJobStatus(user.id, jobId)
        return ResponseEntity.ok(result)
    }
}
