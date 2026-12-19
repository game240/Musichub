package com.musichub.backend.domain.music

import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.data.domain.Slice
import org.springframework.data.domain.Sort
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query

interface MusicFileSummaryRepository : JpaRepository<MusicFileSummary, Long> {
    fun findAllByIdInAndUserIdAndStatus(
        ids: Collection<Long>,
        userId: Long,
        status: MusicFileStatus
    ): List<MusicFileSummary>

    fun findAllByUserIdAndStatus(
        userId: Long,
        status: MusicFileStatus,
        pageable: Pageable
    ): Page<MusicFileSummary>

    fun queryByUserIdAndStatus(
        userId: Long,
        status: MusicFileStatus,
        pageable: Pageable
    ): Slice<MusicFileSummary>

    fun findAllByUserIdAndStatus(
        userId: Long,
        status: MusicFileStatus,
        sort: Sort
    ): List<MusicFileSummary>

    fun findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(
        userId: Long,
        status: MusicFileStatus?
    ): List<MusicFileSummary>

    @Query(
        value = """
            SELECT id, user_id, file_name, title, artist, album, year, genre,
                   track_number, duration_ms, file_size, artwork_storage_key,
                   play_count, last_played_at, status, tag_sync_status, created_at
            FROM music_file
            WHERE user_id = :userId AND status = 'ACTIVE'
            ORDER BY sort_bucket ASC, sort_key ASC, id ASC
        """,
        countQuery = "SELECT COUNT(*) FROM music_file WHERE user_id = :userId AND status = 'ACTIVE'",
        nativeQuery = true
    )
    fun findAllByUserIdAndStatusOrderByKoreanPriority(
        userId: Long,
        pageable: Pageable
    ): Page<MusicFileSummary>

    @Query(
        value = """
            SELECT id, user_id, file_name, title, artist, album, year, genre,
                   track_number, duration_ms, file_size, artwork_storage_key,
                   play_count, last_played_at, status, tag_sync_status, created_at
            FROM music_file
            WHERE user_id = :userId AND status = 'ACTIVE'
            ORDER BY sort_bucket ASC, sort_key ASC, id ASC
        """,
        nativeQuery = true
    )
    fun findSliceByUserIdAndStatusOrderByKoreanPriority(
        userId: Long,
        pageable: Pageable
    ): Slice<MusicFileSummary>

    @Query(
        value = """
            SELECT id, user_id, file_name, title, artist, album, year, genre,
                   track_number, duration_ms, file_size, artwork_storage_key,
                   play_count, last_played_at, status, tag_sync_status, created_at
            FROM music_file
            WHERE user_id = :userId
              AND status = 'ACTIVE'
              AND (
                  STRPOS(LOWER(COALESCE(title, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(artist, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(album, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(file_name, '')), LOWER(:search)) > 0
              )
            ORDER BY sort_bucket ASC, sort_key ASC, id ASC
        """,
        countQuery = """
            SELECT COUNT(*) FROM music_file
            WHERE user_id = :userId
              AND status = 'ACTIVE'
              AND (
                  STRPOS(LOWER(COALESCE(title, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(artist, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(album, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(file_name, '')), LOWER(:search)) > 0
              )
        """,
        nativeQuery = true
    )
    fun searchAllByUserIdAndStatusOrderByKoreanPriority(
        userId: Long,
        search: String,
        pageable: Pageable
    ): Page<MusicFileSummary>

    @Query(
        value = """
            SELECT id, user_id, file_name, title, artist, album, year, genre,
                   track_number, duration_ms, file_size, artwork_storage_key,
                   play_count, last_played_at, status, tag_sync_status, created_at
            FROM music_file
            WHERE user_id = :userId
              AND status = 'ACTIVE'
              AND (
                  STRPOS(LOWER(COALESCE(title, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(artist, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(album, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(file_name, '')), LOWER(:search)) > 0
              )
            ORDER BY sort_bucket ASC, sort_key ASC, id ASC
        """,
        nativeQuery = true
    )
    fun searchSliceByUserIdAndStatusOrderByKoreanPriority(
        userId: Long,
        search: String,
        pageable: Pageable
    ): Slice<MusicFileSummary>

    @Query(
        value = """
            SELECT id, user_id, file_name, title, artist, album, year, genre,
                   track_number, duration_ms, file_size, artwork_storage_key,
                   play_count, last_played_at, status, tag_sync_status, created_at
            FROM music_file
            WHERE user_id = :userId AND status = 'ACTIVE'
            ORDER BY sort_bucket ASC, sort_key ASC, id ASC
        """,
        nativeQuery = true
    )
    fun findAllListByUserIdAndStatusOrderByKoreanPriority(userId: Long): List<MusicFileSummary>

    @Query(
        value = """
            SELECT id, user_id, file_name, title, artist, album, year, genre,
                   track_number, duration_ms, file_size, artwork_storage_key,
                   play_count, last_played_at, status, tag_sync_status, created_at
            FROM music_file
            WHERE user_id = :userId
              AND status = 'ACTIVE'
              AND (
                  STRPOS(LOWER(COALESCE(title, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(artist, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(album, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(file_name, '')), LOWER(:search)) > 0
              )
            ORDER BY sort_bucket ASC, sort_key ASC, id ASC
        """,
        nativeQuery = true
    )
    fun searchAllListByUserIdAndStatusOrderByKoreanPriority(
        userId: Long,
        search: String
    ): List<MusicFileSummary>
}
