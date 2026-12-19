package com.musichub.backend.domain.music

import com.musichub.backend.domain.user.User
import jakarta.persistence.*
import java.time.Instant
import java.util.Locale

enum class MusicFileStatus {
    ACTIVE,
    PROCESSING,
    ERROR,
    DELETED
}

enum class TagSyncStatus {
    SYNCED,
    SYNCING,
    FAILED
}

interface MusicFileFields {
    val id: Long
    val fileName: String
    val title: String?
    val artist: String?
    val album: String?
    val year: Int?
    val genre: String?
    val trackNumber: Int?
    val durationMs: Long?
    val fileSize: Long
    val artworkStorageKey: String?
    val playCount: Int
    val lastPlayedAt: Instant?
    val tagSyncStatus: TagSyncStatus
    val createdAt: Instant
}

@Entity
@Table(name = "music_file")
class MusicFile(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    override val id: Long = 0,

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    val user: User,

    @Column(name = "storage_key", nullable = false, unique = true, length = 500)
    var storageKey: String,

    @Column(name = "file_name", nullable = false, length = 500)
    override var fileName: String,

    @Column(name = "mime_type", nullable = false, length = 100)
    var mimeType: String = "audio/mpeg",

    @Column(name = "file_size", nullable = false)
    override var fileSize: Long,

    // ID3 / Vorbis Metadata
    @Column(length = 500)
    override var title: String? = null,

    @Column(length = 500)
    override var artist: String? = null,

    @Column(length = 500)
    override var album: String? = null,

    override var year: Int? = null,

    @Column(length = 255)
    override var genre: String? = null,

    @Column(name = "track_number")
    override var trackNumber: Int? = null,

    @Column(name = "duration_ms")
    override var durationMs: Long? = null,

    // Lyrics & Playback Stats
    @Column(columnDefinition = "TEXT")
    var lyrics: String? = null,

    @Column(name = "play_count", nullable = false)
    override var playCount: Int = 0,

    @Column(name = "last_played_at")
    override var lastPlayedAt: Instant? = null,

    // Album Artwork
    @Column(name = "artwork_storage_key", length = 500)
    override var artworkStorageKey: String? = null,

    @Column(name = "artwork_mime_type", length = 64)
    var artworkMimeType: String? = null,

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    var status: MusicFileStatus = MusicFileStatus.ACTIVE,

    @Enumerated(EnumType.STRING)
    @Column(name = "tag_sync_status", nullable = false, length = 32)
    override var tagSyncStatus: TagSyncStatus = TagSyncStatus.SYNCED,

    @Column(name = "created_at", nullable = false, updatable = false)
    override val createdAt: Instant = Instant.now(),

    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now(),

    @Column(name = "sort_bucket", nullable = false)
    var sortBucket: Short = 4,

    @Column(name = "sort_key", nullable = false, length = 500)
    var sortKey: String = ""
) : MusicFileFields {
    init {
        refreshSortKeys()
    }

    @PrePersist
    @PreUpdate
    fun refreshSortKeys() {
        val candidate = (title ?: fileName).trim()
        val firstChar = candidate.firstOrNull()
        this.sortBucket = when {
            firstChar == null -> 4
            firstChar in '가'..'힣' || firstChar in 'ㄱ'..'ㅎ' -> 1
            firstChar in 'a'..'z' || firstChar in 'A'..'Z' -> 2
            firstChar in '0'..'9' -> 3
            else -> 4
        }
        this.sortKey = candidate.lowercase(Locale.ROOT).take(500)
    }

    fun updateMetadata(
        title: String?,
        artist: String?,
        album: String?,
        year: Int?,
        genre: String?,
        trackNumber: Int?,
        durationMs: Long?,
        lyrics: String? = null,
        artworkStorageKey: String?,
        artworkMimeType: String?
    ) {
        this.title = title
        this.artist = artist
        this.album = album
        this.year = year
        this.genre = genre
        this.trackNumber = trackNumber
        this.durationMs = durationMs
        this.lyrics = lyrics
        if (artworkStorageKey != null) {
            this.artworkStorageKey = artworkStorageKey
            this.artworkMimeType = artworkMimeType
        }
        this.updatedAt = Instant.now()
        refreshSortKeys()
    }

    fun incrementPlayCount() {
        this.playCount += 1
        this.lastPlayedAt = Instant.now()
        this.updatedAt = Instant.now()
    }

    fun markDeleted() {
        this.status = MusicFileStatus.DELETED
        this.updatedAt = Instant.now()
    }
}
