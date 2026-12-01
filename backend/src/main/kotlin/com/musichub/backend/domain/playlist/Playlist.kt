package com.musichub.backend.domain.playlist

import com.musichub.backend.domain.user.User
import jakarta.persistence.*
import java.time.Instant

@Entity
@Table(name = "playlist")
class Playlist(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    val id: Long = 0,

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    val user: User,

    @Column(nullable = false, length = 120)
    var name: String,

    @Column(length = 500)
    var description: String? = null,

    @Column(name = "created_at", nullable = false, updatable = false)
    val createdAt: Instant = Instant.now(),

    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = Instant.now()
) {
    fun updateDetails(name: String, description: String?) {
        this.name = name
        this.description = description
        this.updatedAt = Instant.now()
    }

    fun touch() {
        this.updatedAt = Instant.now()
    }
}
