package com.musichub.backend.domain.music

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.EnumType
import jakarta.persistence.Enumerated
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.hibernate.annotations.Immutable
import java.time.Instant

/**
 * Read-only projection entity mapped to `music_file` without the large `lyrics` (`TEXT`) column.
 */
@Entity
@Immutable
@Table(name = "music_file")
class MusicFileSummary(
    @Id
    override val id: Long = 0,

    @Column(name = "user_id", nullable = false)
    val userId: Long = 0,

    @Column(name = "file_name", nullable = false, length = 500)
    override val fileName: String = "",

    @Column(length = 500)
    override val title: String? = null,

    @Column(length = 500)
    override val artist: String? = null,

    @Column(length = 500)
    override val album: String? = null,

    override val year: Int? = null,

    @Column(length = 255)
    override val genre: String? = null,

    @Column(name = "track_number")
    override val trackNumber: Int? = null,

    @Column(name = "duration_ms")
    override val durationMs: Long? = null,

    @Column(name = "file_size", nullable = false)
    override val fileSize: Long = 0,

    @Column(name = "artwork_storage_key", length = 500)
    override val artworkStorageKey: String? = null,

    @Column(name = "play_count", nullable = false)
    override val playCount: Int = 0,

    @Column(name = "last_played_at")
    override val lastPlayedAt: Instant? = null,

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    val status: MusicFileStatus = MusicFileStatus.ACTIVE,

    @Enumerated(EnumType.STRING)
    @Column(name = "tag_sync_status", nullable = false, length = 32)
    override val tagSyncStatus: TagSyncStatus = TagSyncStatus.SYNCED,

    @Column(name = "created_at", nullable = false, updatable = false)
    override val createdAt: Instant = Instant.now()
) : MusicFileFields
