package com.musichub.backend.domain.playlist

import com.musichub.backend.domain.music.MusicFile
import jakarta.persistence.*
import java.time.Instant

@Entity
@Table(name = "playlist_item")
class PlaylistItem(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    val id: Long = 0,

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "playlist_id", nullable = false)
    val playlist: Playlist,

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "music_file_id", nullable = false)
    val musicFile: MusicFile,

    @Column(nullable = false)
    var position: Int,

    @Column(name = "added_at", nullable = false, updatable = false)
    val addedAt: Instant = Instant.now()
)
