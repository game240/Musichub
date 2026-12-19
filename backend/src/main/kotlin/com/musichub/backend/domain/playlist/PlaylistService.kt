package com.musichub.backend.domain.playlist

import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileDto
import com.musichub.backend.domain.music.MusicFileFields
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.storage.StorageService
import com.musichub.backend.domain.user.UserRepository
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Instant

data class PlaylistSummaryDto(
    val id: Long,
    val name: String,
    val description: String?,
    val trackCount: Int,
    val totalDurationMs: Long,
    val coverArtworkUrls: List<String>,
    val createdAt: Instant,
    val updatedAt: Instant
)

data class PlaylistItemDto(
    val itemId: Long,
    val position: Int,
    val addedAt: Instant,
    val track: MusicFileDto
)

data class PlaylistDetailDto(
    val id: Long,
    val name: String,
    val description: String?,
    val trackCount: Int,
    val totalDurationMs: Long,
    val coverArtworkUrls: List<String>,
    val items: List<PlaylistItemDto>,
    val createdAt: Instant,
    val updatedAt: Instant
)

data class AddPlaylistTracksResponse(
    val addedCount: Int,
    val totalTrackCount: Int
)

@Service
class PlaylistService(
    private val playlistRepository: PlaylistRepository,
    private val playlistItemRepository: PlaylistItemRepository,
    private val musicFileRepository: MusicFileRepository,
    private val userRepository: UserRepository,
    private val storageService: StorageService
) {
    companion object {
        private const val MAX_NAME_LENGTH = 120
        private const val MAX_DESCRIPTION_LENGTH = 500
        private const val MAX_COVER_ARTWORKS = 4
    }

    private fun normalizeName(rawName: String): String {
        val trimmed = rawName.trim()
        require(trimmed.isNotEmpty()) { "플레이리스트 이름을 입력해 주세요." }
        require(trimmed.length <= MAX_NAME_LENGTH) { "플레이리스트 이름은 최대 ${MAX_NAME_LENGTH}자까지 입력할 수 있습니다." }
        return trimmed
    }

    private fun normalizeDescription(rawDescription: String?): String? {
        val trimmed = rawDescription?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        require(trimmed.length <= MAX_DESCRIPTION_LENGTH) {
            "플레이리스트 설명은 최대 ${MAX_DESCRIPTION_LENGTH}자까지 입력할 수 있습니다."
        }
        return trimmed
    }

    private fun findOwnedPlaylist(userId: Long, playlistId: Long): Playlist {
        return playlistRepository.findByIdAndUserId(playlistId, userId)
            .orElseThrow { NoSuchElementException("플레이리스트를 찾을 수 없습니다.") }
    }

    private fun resolveActiveTrackMap(userId: Long, musicFileIds: List<Long>): Map<Long, MusicFile> {
        if (musicFileIds.isEmpty()) return emptyMap()
        val distinctIds = musicFileIds.distinct()
        val found = musicFileRepository.findAllByIdInAndUserIdAndStatus(
            ids = distinctIds,
            userId = userId,
            status = MusicFileStatus.ACTIVE
        )
        if (found.size != distinctIds.size) {
            throw IllegalArgumentException("유효하지 않거나 접근할 수 없는 음원이 포함되어 있습니다.")
        }
        return found.associateBy { it.id }
    }

    private fun toMusicDto(fields: MusicFileFields): MusicFileDto {
        val artworkUrl = fields.artworkStorageKey?.let { storageService.generatePresignedGetUrl(it) }
        return MusicFileDto.from(fields, artworkUrl)
    }

    private fun extractCoverArtworkUrls(activeItems: List<PlaylistItem>): List<String> {
        val seenTrackIds = HashSet<Long>()
        val urls = mutableListOf<String>()
        for (item in activeItems) {
            val file = item.musicFile
            val key = file.artworkStorageKey ?: continue
            if (seenTrackIds.add(file.id)) {
                urls.add(storageService.generatePresignedGetUrl(key))
                if (urls.size >= MAX_COVER_ARTWORKS) break
            }
        }
        return urls
    }

    private fun extractCoverArtworkUrlsFromItems(itemDtos: List<PlaylistItemDto>): List<String> {
        val seenTrackIds = HashSet<Long>()
        val urls = mutableListOf<String>()
        for (item in itemDtos) {
            val url = item.track.artworkUrl ?: continue
            if (seenTrackIds.add(item.track.id)) {
                urls.add(url)
                if (urls.size >= MAX_COVER_ARTWORKS) break
            }
        }
        return urls
    }

    private fun toSummaryDto(playlist: Playlist, activeItems: List<PlaylistItem>): PlaylistSummaryDto {
        return PlaylistSummaryDto(
            id = playlist.id,
            name = playlist.name,
            description = playlist.description,
            trackCount = activeItems.size,
            totalDurationMs = activeItems.sumOf { it.musicFile.durationMs ?: 0L },
            coverArtworkUrls = extractCoverArtworkUrls(activeItems),
            createdAt = playlist.createdAt,
            updatedAt = playlist.updatedAt
        )
    }

    private fun toDetailDtoFromItemDtos(playlist: Playlist, itemDtos: List<PlaylistItemDto>): PlaylistDetailDto {
        return PlaylistDetailDto(
            id = playlist.id,
            name = playlist.name,
            description = playlist.description,
            trackCount = itemDtos.size,
            totalDurationMs = itemDtos.sumOf { it.track.durationMs ?: 0L },
            coverArtworkUrls = extractCoverArtworkUrlsFromItems(itemDtos),
            items = itemDtos,
            createdAt = playlist.createdAt,
            updatedAt = playlist.updatedAt
        )
    }

    private fun toDetailDto(playlist: Playlist, activeItems: List<PlaylistItem>): PlaylistDetailDto {
        val itemDtos = activeItems.mapIndexed { idx, item ->
            PlaylistItemDto(
                itemId = item.id,
                position = idx,
                addedAt = item.addedAt,
                track = toMusicDto(item.musicFile)
            )
        }
        return toDetailDtoFromItemDtos(playlist, itemDtos)
    }

    @Transactional(readOnly = true)
    fun listPlaylists(userId: Long): List<PlaylistSummaryDto> {
        val playlists = playlistRepository.findAllByUserIdOrderByUpdatedAtDescIdDesc(userId)
        if (playlists.isEmpty()) return emptyList()

        val statsByPlaylistId = playlistItemRepository
            .aggregateStatsByPlaylistIdsAndStatus(playlists.map { it.id })
            .associateBy { it.playlistId }

        return playlists.map { playlist ->
            val stats = statsByPlaylistId[playlist.id]
            PlaylistSummaryDto(
                id = playlist.id,
                name = playlist.name,
                description = playlist.description,
                trackCount = (stats?.trackCount ?: 0L).toInt(),
                totalDurationMs = stats?.totalDurationMs ?: 0L,
                coverArtworkUrls = emptyList(),
                createdAt = playlist.createdAt,
                updatedAt = playlist.updatedAt
            )
        }
    }

    @Transactional
    fun createPlaylist(userId: Long, name: String, description: String?, musicFileIds: List<Long> = emptyList()): PlaylistSummaryDto {
        val user = userRepository.findById(userId)
            .orElseThrow { IllegalArgumentException("사용자를 찾을 수 없습니다.") }

        val cleanName = normalizeName(name)
        val cleanDescription = normalizeDescription(description)
        val trackMap = resolveActiveTrackMap(userId, musicFileIds)

        val playlist = playlistRepository.save(
            Playlist(
                user = user,
                name = cleanName,
                description = cleanDescription
            )
        )

        val savedItems = if (musicFileIds.isNotEmpty()) {
            val items = musicFileIds.mapIndexed { idx, trackId ->
                PlaylistItem(
                    playlist = playlist,
                    musicFile = trackMap.getValue(trackId),
                    position = idx
                )
            }
            playlistItemRepository.saveAll(items)
        } else {
            emptyList()
        }

        return toSummaryDto(playlist, savedItems)
    }

    @Transactional(readOnly = true)
    fun getPlaylistDetail(userId: Long, playlistId: Long): PlaylistDetailDto {
        val playlist = findOwnedPlaylist(userId, playlistId)
        val rows = playlistItemRepository.findAllSummaryRowsByPlaylistIdAndStatusOrderByPosition(playlistId)
        val itemDtos = rows.mapIndexed { idx, row ->
            PlaylistItemDto(
                itemId = row.itemId,
                position = idx,
                addedAt = row.addedAt,
                track = toMusicDto(row)
            )
        }
        return toDetailDtoFromItemDtos(playlist, itemDtos)
    }

    @Transactional
    fun updatePlaylist(userId: Long, playlistId: Long, name: String, description: String?): PlaylistSummaryDto {
        val playlist = findOwnedPlaylist(userId, playlistId)
        playlist.updateDetails(
            name = normalizeName(name),
            description = normalizeDescription(description)
        )
        val activeItems = playlistItemRepository
            .findAllWithMusicFileByPlaylistIdOrderByPosition(playlistId)
            .filter { it.musicFile.status == MusicFileStatus.ACTIVE }
        return toSummaryDto(playlist, activeItems)
    }

    @Transactional
    fun deletePlaylist(userId: Long, playlistId: Long) {
        val playlist = findOwnedPlaylist(userId, playlistId)
        playlistRepository.delete(playlist)
    }

    @Transactional
    fun addTracks(userId: Long, playlistId: Long, musicFileIds: List<Long>): AddPlaylistTracksResponse {
        require(musicFileIds.isNotEmpty()) { "추가할 음원 목록이 비어 있습니다." }

        val playlist = findOwnedPlaylist(userId, playlistId)
        val trackMap = resolveActiveTrackMap(userId, musicFileIds)
        val existingItems = playlistItemRepository.findAllWithMusicFileByPlaylistIdOrderByPosition(playlistId)
        val nextStartPosition = (existingItems.maxOfOrNull { it.position } ?: -1) + 1

        val newItems = musicFileIds.mapIndexed { offset, trackId ->
            PlaylistItem(
                playlist = playlist,
                musicFile = trackMap.getValue(trackId),
                position = nextStartPosition + offset
            )
        }
        playlistItemRepository.saveAll(newItems)
        playlist.touch()

        val activeCount = existingItems.count { it.musicFile.status == MusicFileStatus.ACTIVE } + newItems.size
        return AddPlaylistTracksResponse(
            addedCount = newItems.size,
            totalTrackCount = activeCount
        )
    }

    @Transactional
    fun removeTrack(userId: Long, playlistId: Long, itemId: Long) {
        val playlist = findOwnedPlaylist(userId, playlistId)
        val targetItem = playlistItemRepository.findByIdAndPlaylistId(itemId, playlistId)
            .orElseThrow { NoSuchElementException("플레이리스트 항목을 찾을 수 없습니다.") }

        playlistItemRepository.delete(targetItem)
        playlistItemRepository.flush()

        val remainingItems = playlistItemRepository.findAllWithMusicFileByPlaylistIdOrderByPosition(playlistId)
        remainingItems.forEachIndexed { idx, item ->
            item.position = idx
        }
        playlist.touch()
    }

    @Transactional
    fun reorderTracks(userId: Long, playlistId: Long, orderedItemIds: List<Long>): PlaylistDetailDto {
        val playlist = findOwnedPlaylist(userId, playlistId)
        val activeItems = playlistItemRepository
            .findAllWithMusicFileByPlaylistIdOrderByPosition(playlistId)
            .filter { it.musicFile.status == MusicFileStatus.ACTIVE }

        val currentItemMap = activeItems.associateBy { it.id }
        if (orderedItemIds.size != activeItems.size || orderedItemIds.toSet() != currentItemMap.keys) {
            throw IllegalArgumentException("잘못된 트랙 순서 요청입니다.")
        }

        val reorderedItems = orderedItemIds.mapIndexed { idx, itemId ->
            val item = currentItemMap.getValue(itemId)
            item.position = idx
            item
        }
        playlist.touch()

        return toDetailDto(playlist, reorderedItems)
    }
}
