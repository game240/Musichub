package com.musichub.backend.domain.music

import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.data.domain.Sort
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import java.util.Optional

interface MusicFileRepository : JpaRepository<MusicFile, Long> {
    fun findByIdAndUserId(id: Long, userId: Long): Optional<MusicFile>

    fun findAllByIdInAndUserIdAndStatus(
        ids: Collection<Long>,
        userId: Long,
        status: MusicFileStatus
    ): List<MusicFile>

    fun findAllByUserIdAndStatus(
        userId: Long,
        status: MusicFileStatus,
        pageable: Pageable
    ): Page<MusicFile>

    fun findAllByUserIdAndStatus(
        userId: Long,
        status: MusicFileStatus,
        sort: Sort
    ): List<MusicFile>

    fun findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc(
        userId: Long,
        status: MusicFileStatus?
    ): List<MusicFile>

    @Query(
        value = """
            SELECT * FROM music_file
            WHERE user_id = :userId AND status = 'ACTIVE'
            ORDER BY
                CASE
                    WHEN TRIM(COALESCE(title, file_name)) ~ '^[가-힣ㄱ-ㅎ]' THEN 1
                    WHEN TRIM(COALESCE(title, file_name)) ~* '^[a-z]' THEN 2
                    WHEN TRIM(COALESCE(title, file_name)) ~ '^[0-9]' THEN 3
                    ELSE 4
                END ASC,
                LOWER(TRIM(COALESCE(title, file_name))) ASC,
                id ASC
        """,
        countQuery = "SELECT COUNT(*) FROM music_file WHERE user_id = :userId AND status = 'ACTIVE'",
        nativeQuery = true
    )
    fun findAllByUserIdAndStatusOrderByKoreanPriority(
        userId: Long,
        pageable: Pageable
    ): Page<MusicFile>

    @Query(
        value = """
            SELECT * FROM music_file
            WHERE user_id = :userId
              AND status = 'ACTIVE'
              AND (
                  STRPOS(LOWER(COALESCE(title, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(artist, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(album, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(file_name, '')), LOWER(:search)) > 0
              )
            ORDER BY
                CASE
                    WHEN TRIM(COALESCE(title, file_name)) ~ '^[가-힣ㄱ-ㅎ]' THEN 1
                    WHEN TRIM(COALESCE(title, file_name)) ~* '^[a-z]' THEN 2
                    WHEN TRIM(COALESCE(title, file_name)) ~ '^[0-9]' THEN 3
                    ELSE 4
                END ASC,
                LOWER(TRIM(COALESCE(title, file_name))) ASC,
                id ASC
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
    ): Page<MusicFile>

    @Query(
        value = """
            SELECT * FROM music_file
            WHERE user_id = :userId AND status = 'ACTIVE'
            ORDER BY
                CASE
                    WHEN TRIM(COALESCE(title, file_name)) ~ '^[가-힣ㄱ-ㅎ]' THEN 1
                    WHEN TRIM(COALESCE(title, file_name)) ~* '^[a-z]' THEN 2
                    WHEN TRIM(COALESCE(title, file_name)) ~ '^[0-9]' THEN 3
                    ELSE 4
                END ASC,
                LOWER(TRIM(COALESCE(title, file_name))) ASC,
                id ASC
        """,
        nativeQuery = true
    )
    fun findAllListByUserIdAndStatusOrderByKoreanPriority(userId: Long): List<MusicFile>

    @Query(
        value = """
            SELECT * FROM music_file
            WHERE user_id = :userId
              AND status = 'ACTIVE'
              AND (
                  STRPOS(LOWER(COALESCE(title, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(artist, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(album, '')), LOWER(:search)) > 0
                  OR STRPOS(LOWER(COALESCE(file_name, '')), LOWER(:search)) > 0
              )
            ORDER BY
                CASE
                    WHEN TRIM(COALESCE(title, file_name)) ~ '^[가-힣ㄱ-ㅎ]' THEN 1
                    WHEN TRIM(COALESCE(title, file_name)) ~* '^[a-z]' THEN 2
                    WHEN TRIM(COALESCE(title, file_name)) ~ '^[0-9]' THEN 3
                    ELSE 4
                END ASC,
                LOWER(TRIM(COALESCE(title, file_name))) ASC,
                id ASC
        """,
        nativeQuery = true
    )
    fun searchAllListByUserIdAndStatusOrderByKoreanPriority(
        userId: Long,
        search: String
    ): List<MusicFile>

    @Query("SELECT COALESCE(SUM(m.fileSize), 0) FROM MusicFile m WHERE m.user.id = :userId")
    fun sumFileSizeByUserId(userId: Long): Long

    @Query("SELECT COALESCE(SUM(m.fileSize), 0) FROM MusicFile m")
    fun sumTotalFileSize(): Long

    fun countByUserIdAndStatus(userId: Long, status: MusicFileStatus): Long

    @Query(
        """
        SELECT m.artworkStorageKey
        FROM MusicFile m
        WHERE m.user.id = :userId
          AND m.status = :status
          AND m.artworkStorageKey IS NOT NULL
        ORDER BY m.createdAt DESC
        """
    )
    fun findRecentArtworkStorageKeys(
        userId: Long,
        status: MusicFileStatus,
        pageable: Pageable
    ): List<String>

    @Query("SELECT m.user.id, COUNT(m) FROM MusicFile m WHERE m.status = :status AND m.user.id IN :userIds GROUP BY m.user.id")
    fun countTracksByUserIdsAndStatus(userIds: Collection<Long>, status: MusicFileStatus): List<Array<Any>>

    @Query("""
        SELECT DISTINCT TRIM(m.artist)
        FROM MusicFile m
        WHERE m.user.id = :userId
          AND m.status = :status
          AND m.artist IS NOT NULL
          AND TRIM(m.artist) != ''
        ORDER BY TRIM(m.artist) ASC
    """)
    fun findDistinctArtistsByUserIdAndStatus(
        userId: Long,
        status: MusicFileStatus = MusicFileStatus.ACTIVE
    ): List<String>

    @Query("""
        SELECT DISTINCT TRIM(m.album)
        FROM MusicFile m
        WHERE m.user.id = :userId
          AND m.status = :status
          AND m.album IS NOT NULL
          AND TRIM(m.album) != ''
        ORDER BY TRIM(m.album) ASC
    """)
    fun findDistinctAlbumsByUserIdAndStatus(
        userId: Long,
        status: MusicFileStatus = MusicFileStatus.ACTIVE
    ): List<String>

    @Query("""
        SELECT DISTINCT TRIM(m.album)
        FROM MusicFile m
        WHERE m.user.id = :userId
          AND m.status = :status
          AND m.album IS NOT NULL
          AND TRIM(m.album) != ''
          AND LOWER(TRIM(m.artist)) = LOWER(TRIM(:artist))
        ORDER BY TRIM(m.album) ASC
    """)
    fun findDistinctAlbumsByUserIdAndArtistAndStatus(
        userId: Long,
        artist: String,
        status: MusicFileStatus = MusicFileStatus.ACTIVE
    ): List<String>

    @Query(
        """
        SELECT m FROM MusicFile m
        JOIN FETCH m.user u
        WHERE m.status = com.musichub.backend.domain.music.MusicFileStatus.DELETED
           OR m.storageKey LIKE CONCAT('users/', CONCAT(CAST(u.id AS String), '/%'))
           OR (m.artworkStorageKey IS NOT NULL AND m.artworkStorageKey LIKE CONCAT('users/', CONCAT(CAST(u.id AS String), '/%')))
        ORDER BY m.id ASC
        """
    )
    fun findLegacyOrDeletedStorageCandidates(pageable: Pageable): List<MusicFile>
}
