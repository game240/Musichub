package com.musichub.backend.domain.playlist

import com.musichub.backend.global.security.UserPrincipal
import jakarta.validation.Valid
import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.NotEmpty
import jakarta.validation.constraints.Size
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.core.annotation.AuthenticationPrincipal
import org.springframework.web.bind.annotation.*

data class CreatePlaylistRequest(
    @field:NotBlank(message = "플레이리스트 이름을 입력해 주세요.")
    @field:Size(max = 120, message = "플레이리스트 이름은 최대 120자까지 입력할 수 있습니다.")
    val name: String,

    @field:Size(max = 500, message = "플레이리스트 설명은 최대 500자까지 입력할 수 있습니다.")
    val description: String? = null,

    val musicFileIds: List<Long> = emptyList()
)

data class UpdatePlaylistRequest(
    @field:NotBlank(message = "플레이리스트 이름을 입력해 주세요.")
    @field:Size(max = 120, message = "플레이리스트 이름은 최대 120자까지 입력할 수 있습니다.")
    val name: String,

    @field:Size(max = 500, message = "플레이리스트 설명은 최대 500자까지 입력할 수 있습니다.")
    val description: String? = null
)

data class AddPlaylistTracksRequest(
    @field:NotEmpty(message = "추가할 음원 ID 목록은 비어 있을 수 없습니다.")
    val musicFileIds: List<Long>
)

data class ReorderPlaylistTracksRequest(
    val orderedItemIds: List<Long>
)

@RestController
@RequestMapping("/api/playlists")
class PlaylistController(
    private val playlistService: PlaylistService
) {
    @GetMapping
    fun listPlaylists(
        @AuthenticationPrincipal user: UserPrincipal
    ): ResponseEntity<List<PlaylistSummaryDto>> {
        return ResponseEntity.ok(playlistService.listPlaylists(user.id))
    }

    @PostMapping
    fun createPlaylist(
        @AuthenticationPrincipal user: UserPrincipal,
        @Valid @RequestBody request: CreatePlaylistRequest
    ): ResponseEntity<PlaylistSummaryDto> {
        val created = playlistService.createPlaylist(
            userId = user.id,
            name = request.name,
            description = request.description,
            musicFileIds = request.musicFileIds
        )
        return ResponseEntity.status(HttpStatus.CREATED).body(created)
    }

    @GetMapping("/{id}")
    fun getPlaylistDetail(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long
    ): ResponseEntity<PlaylistDetailDto> {
        return ResponseEntity.ok(playlistService.getPlaylistDetail(user.id, id))
    }

    @PatchMapping("/{id}")
    fun updatePlaylist(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long,
        @Valid @RequestBody request: UpdatePlaylistRequest
    ): ResponseEntity<PlaylistSummaryDto> {
        val updated = playlistService.updatePlaylist(
            userId = user.id,
            playlistId = id,
            name = request.name,
            description = request.description
        )
        return ResponseEntity.ok(updated)
    }

    @DeleteMapping("/{id}")
    fun deletePlaylist(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long
    ): ResponseEntity<Void> {
        playlistService.deletePlaylist(user.id, id)
        return ResponseEntity.noContent().build()
    }

    @PostMapping("/{id}/tracks")
    fun addTracks(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long,
        @Valid @RequestBody request: AddPlaylistTracksRequest
    ): ResponseEntity<AddPlaylistTracksResponse> {
        return ResponseEntity.ok(playlistService.addTracks(user.id, id, request.musicFileIds))
    }

    @DeleteMapping("/{id}/tracks/{itemId}")
    fun removeTrack(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long,
        @PathVariable itemId: Long
    ): ResponseEntity<Void> {
        playlistService.removeTrack(user.id, id, itemId)
        return ResponseEntity.noContent().build()
    }

    @PutMapping("/{id}/tracks/order")
    fun reorderTracks(
        @AuthenticationPrincipal user: UserPrincipal,
        @PathVariable id: Long,
        @RequestBody request: ReorderPlaylistTracksRequest
    ): ResponseEntity<PlaylistDetailDto> {
        return ResponseEntity.ok(playlistService.reorderTracks(user.id, id, request.orderedItemIds))
    }
}
