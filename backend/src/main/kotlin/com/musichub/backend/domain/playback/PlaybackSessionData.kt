package com.musichub.backend.domain.playback

import com.fasterxml.jackson.annotation.JsonIgnoreProperties

@JsonIgnoreProperties(ignoreUnknown = true)
data class PlaybackSessionData(
    val currentTrackId: Long? = null,
    val queueTrackIds: List<Long> = emptyList(),
    val shuffledTrackIds: List<Long> = emptyList(),
    val queueIndex: Int = 0,
    val isShuffle: Boolean = false,
    val repeatMode: String = "OFF",
    val currentPositionMs: Long = 0,
    val updatedAt: Long = System.currentTimeMillis()
)
