package com.musichub.backend.domain.storage

import com.musichub.backend.domain.music.MusicFile
import com.musichub.backend.domain.music.MusicFileRepository
import com.musichub.backend.domain.music.MusicFileStatus
import com.musichub.backend.domain.user.UserRepository
import org.slf4j.LoggerFactory
import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionOperations

enum class StorageMigrationAction {
    PLANNED_MIGRATE,
    PLANNED_CLEANUP_DELETED,
    MIGRATED,
    CLEANED_DELETED,
    SKIPPED,
    FAILED
}

data class StorageMigrationItemResult(
    val musicFileId: Long,
    val userId: Long,
    val userEmail: String,
    val action: StorageMigrationAction,
    val oldStorageKey: String,
    val newStorageKey: String? = null,
    val oldArtworkKey: String? = null,
    val newArtworkKey: String? = null,
    val message: String? = null
)

data class StorageMigrationResultDto(
    val dryRun: Boolean,
    val scannedCount: Int,
    val migratedCount: Int,
    val cleanedDeletedCount: Int,
    val skippedCount: Int,
    val failedCount: Int,
    val items: List<StorageMigrationItemResult>
)

@Service
class StorageMigrationService(
    private val musicFileRepository: MusicFileRepository,
    private val userRepository: UserRepository,
    private val storageService: StorageService,
    private val storageKeyBuilder: StorageKeyBuilder,
    private val transactionOperations: TransactionOperations = TransactionOperations.withoutTransaction()
) {
    private val logger = LoggerFactory.getLogger(javaClass)

    fun migrateLegacyKeys(dryRun: Boolean = true, limit: Int = 100): StorageMigrationResultDto {
        val clampedLimit = limit.coerceIn(1, 500)
        val candidates = musicFileRepository.findLegacyOrDeletedStorageCandidates(PageRequest.of(0, clampedLimit))

        val items = candidates.map { candidate ->
            if (candidate.status == MusicFileStatus.DELETED) {
                cleanupDeletedFile(candidate, dryRun)
            } else {
                migrateSingleFile(candidate, dryRun)
            }
        }

        return StorageMigrationResultDto(
            dryRun = dryRun,
            scannedCount = items.size,
            migratedCount = items.count {
                it.action == StorageMigrationAction.MIGRATED || it.action == StorageMigrationAction.PLANNED_MIGRATE
            },
            cleanedDeletedCount = items.count {
                it.action == StorageMigrationAction.CLEANED_DELETED ||
                    it.action == StorageMigrationAction.PLANNED_CLEANUP_DELETED
            },
            skippedCount = items.count { it.action == StorageMigrationAction.SKIPPED },
            failedCount = items.count { it.action == StorageMigrationAction.FAILED },
            items = items
        )
    }

    private fun cleanupDeletedFile(candidate: MusicFile, dryRun: Boolean): StorageMigrationItemResult {
        val user = candidate.user
        if (dryRun) {
            return StorageMigrationItemResult(
                musicFileId = candidate.id,
                userId = user.id,
                userEmail = user.email,
                action = StorageMigrationAction.PLANNED_CLEANUP_DELETED,
                oldStorageKey = candidate.storageKey,
                oldArtworkKey = candidate.artworkStorageKey
            )
        }

        return try {
            val keysToDelete = transactionOperations.execute {
                val latest = musicFileRepository.findById(candidate.id).orElse(null)
                    ?: return@execute null
                if (latest.status != MusicFileStatus.DELETED) {
                    return@execute null
                }

                val owner = latest.user
                val keys = listOfNotNull(latest.storageKey, latest.artworkStorageKey)
                musicFileRepository.delete(latest)
                musicFileRepository.flush()

                owner.storageUsedBytes = musicFileRepository.sumFileSizeByUserId(owner.id)
                userRepository.save(owner)
                keys
            }

            if (keysToDelete == null) {
                StorageMigrationItemResult(
                    musicFileId = candidate.id,
                    userId = user.id,
                    userEmail = user.email,
                    action = StorageMigrationAction.SKIPPED,
                    oldStorageKey = candidate.storageKey,
                    oldArtworkKey = candidate.artworkStorageKey,
                    message = "삭제 상태가 아니거나 이미 정리된 레코드입니다."
                )
            } else {
                safeDeleteKeys(keysToDelete)
                StorageMigrationItemResult(
                    musicFileId = candidate.id,
                    userId = user.id,
                    userEmail = user.email,
                    action = StorageMigrationAction.CLEANED_DELETED,
                    oldStorageKey = candidate.storageKey,
                    oldArtworkKey = candidate.artworkStorageKey
                )
            }
        } catch (e: Exception) {
            logger.warn("DELETED 트랙 정리 실패 (musicFileId={}): {}", candidate.id, e.message)
            StorageMigrationItemResult(
                musicFileId = candidate.id,
                userId = user.id,
                userEmail = user.email,
                action = StorageMigrationAction.FAILED,
                oldStorageKey = candidate.storageKey,
                oldArtworkKey = candidate.artworkStorageKey,
                message = e.message
            )
        }
    }

    private fun migrateSingleFile(candidate: MusicFile, dryRun: Boolean): StorageMigrationItemResult {
        val user = candidate.user
        val oldAudioKey = candidate.storageKey
        val oldArtworkKey = candidate.artworkStorageKey
        val targetAudioKey = storageKeyBuilder.rewriteLegacyKey(user, oldAudioKey)
        val targetArtworkKey = oldArtworkKey?.let { storageKeyBuilder.rewriteLegacyKey(user, it) }

        if (targetAudioKey == null && targetArtworkKey == null) {
            return StorageMigrationItemResult(
                musicFileId = candidate.id,
                userId = user.id,
                userEmail = user.email,
                action = StorageMigrationAction.SKIPPED,
                oldStorageKey = oldAudioKey,
                oldArtworkKey = oldArtworkKey
            )
        }

        if (dryRun) {
            return StorageMigrationItemResult(
                musicFileId = candidate.id,
                userId = user.id,
                userEmail = user.email,
                action = StorageMigrationAction.PLANNED_MIGRATE,
                oldStorageKey = oldAudioKey,
                newStorageKey = targetAudioKey,
                oldArtworkKey = oldArtworkKey,
                newArtworkKey = targetArtworkKey
            )
        }

        if (targetAudioKey != null && !storageService.exists(oldAudioKey)) {
            return StorageMigrationItemResult(
                musicFileId = candidate.id,
                userId = user.id,
                userEmail = user.email,
                action = StorageMigrationAction.FAILED,
                oldStorageKey = oldAudioKey,
                newStorageKey = targetAudioKey,
                oldArtworkKey = oldArtworkKey,
                newArtworkKey = targetArtworkKey,
                message = "원본 오디오 오브젝트가 R2에 존재하지 않습니다."
            )
        }

        if (targetArtworkKey != null && !storageService.exists(oldArtworkKey!!)) {
            return StorageMigrationItemResult(
                musicFileId = candidate.id,
                userId = user.id,
                userEmail = user.email,
                action = StorageMigrationAction.FAILED,
                oldStorageKey = oldAudioKey,
                newStorageKey = targetAudioKey,
                oldArtworkKey = oldArtworkKey,
                newArtworkKey = targetArtworkKey,
                message = "원본 아트워크 오브젝트가 R2에 존재하지 않습니다."
            )
        }

        val copiedKeys = mutableListOf<String>()
        return try {
            if (targetAudioKey != null) {
                storageService.copyObject(oldAudioKey, targetAudioKey)
                copiedKeys.add(targetAudioKey)
            }
            if (targetArtworkKey != null) {
                storageService.copyObject(oldArtworkKey!!, targetArtworkKey)
                copiedKeys.add(targetArtworkKey)
            }

            transactionOperations.execute {
                val latest = musicFileRepository.findById(candidate.id).orElse(null)
                    ?: throw IllegalStateException("음원 레코드가 존재하지 않습니다.")

                if (latest.status == MusicFileStatus.DELETED) {
                    throw IllegalStateException("마이그레이션 중 삭제된 음원입니다.")
                }
                if (targetAudioKey != null && latest.storageKey != oldAudioKey) {
                    throw IllegalStateException("스토리지 키가 다른 작업에 의해 변경되었습니다.")
                }
                if (targetArtworkKey != null && latest.artworkStorageKey != oldArtworkKey) {
                    throw IllegalStateException("아트워크 스토리지 키가 다른 작업에 의해 변경되었습니다.")
                }

                if (targetAudioKey != null) {
                    latest.storageKey = targetAudioKey
                }
                if (targetArtworkKey != null) {
                    latest.artworkStorageKey = targetArtworkKey
                }
                musicFileRepository.save(latest)
            }

            val oldKeysToDelete = buildList {
                if (targetAudioKey != null) add(oldAudioKey)
                if (targetArtworkKey != null && oldArtworkKey != null) add(oldArtworkKey)
            }
            safeDeleteKeys(oldKeysToDelete)

            StorageMigrationItemResult(
                musicFileId = candidate.id,
                userId = user.id,
                userEmail = user.email,
                action = StorageMigrationAction.MIGRATED,
                oldStorageKey = oldAudioKey,
                newStorageKey = targetAudioKey,
                oldArtworkKey = oldArtworkKey,
                newArtworkKey = targetArtworkKey
            )
        } catch (e: Exception) {
            logger.warn("R2 키 마이그레이션 실패 (musicFileId={}): {}", candidate.id, e.message)
            safeDeleteKeys(copiedKeys)
            StorageMigrationItemResult(
                musicFileId = candidate.id,
                userId = user.id,
                userEmail = user.email,
                action = StorageMigrationAction.FAILED,
                oldStorageKey = oldAudioKey,
                newStorageKey = targetAudioKey,
                oldArtworkKey = oldArtworkKey,
                newArtworkKey = targetArtworkKey,
                message = e.message
            )
        }
    }

    private fun safeDeleteKeys(keys: List<String>) {
        keys.forEach { key ->
            try {
                storageService.delete(key)
            } catch (e: Exception) {
                logger.warn("R2 오브젝트 정리 실패 (key={}): {}", key, e.message)
            }
        }
    }
}
