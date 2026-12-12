package com.musichub.backend.domain.storage

import com.musichub.backend.domain.user.User
import org.springframework.stereotype.Component
import java.util.UUID

/**
 * Generates and validates email-based Cloudflare R2 object keys.
 */
@Component
class StorageKeyBuilder {

    companion object {
        private const val MAX_FOLDER_LENGTH = 200
        private const val MAX_EXTENSION_LENGTH = 16
        private val DISALLOWED_FOLDER_CHARS = Regex("[^a-z0-9@._+-]")
        private val MULTI_DOTS = Regex("\\.{2,}")
        private val NON_ALNUM = Regex("[^a-z0-9]")
    }

    fun userFolder(user: User): String = userFolderFromEmail(user.email)

    fun userFolderFromEmail(email: String): String {
        val sanitized = email.trim()
            .lowercase()
            .replace(DISALLOWED_FOLDER_CHARS, "_")
            .replace(MULTI_DOTS, "_")
            .trim('.')
            .take(MAX_FOLDER_LENGTH)
        return sanitized.ifBlank { "unknown" }
    }

    fun audioKey(user: User, extension: String?): String = audioKey(user.email, extension)

    fun audioKey(email: String, extension: String?): String {
        val folder = userFolderFromEmail(email)
        val ext = sanitizeExtension(extension, "mp3")
        return "users/$folder/audio/${UUID.randomUUID()}.$ext"
    }

    fun artworkKey(user: User, extension: String?): String = artworkKey(user.email, extension)

    fun artworkKey(email: String, extension: String?): String {
        val folder = userFolderFromEmail(email)
        val ext = sanitizeExtension(extension, "jpg")
        return "users/$folder/artwork/${UUID.randomUUID()}.$ext"
    }

    fun isOwnedKey(user: User, storageKey: String): Boolean {
        if (storageKey.isBlank() || storageKey.contains("..")) {
            return false
        }
        val emailPrefix = "users/${userFolder(user)}/"
        val legacyPrefix = "users/${user.id}/"
        return storageKey.startsWith(emailPrefix) || storageKey.startsWith(legacyPrefix)
    }

    fun rewriteLegacyKey(user: User, existingKey: String): String? {
        val legacyPrefix = "users/${user.id}/"
        val targetPrefix = "users/${userFolder(user)}/"
        if (!existingKey.startsWith(legacyPrefix) || legacyPrefix == targetPrefix) {
            return null
        }
        val suffix = existingKey.removePrefix(legacyPrefix)
        if (suffix.isBlank() || suffix.contains("..")) {
            return null
        }
        return "$targetPrefix$suffix"
    }

    private fun sanitizeExtension(extension: String?, defaultExtension: String): String {
        val cleaned = (extension ?: "")
            .trim()
            .lowercase()
            .replace(NON_ALNUM, "")
            .take(MAX_EXTENSION_LENGTH)
        return cleaned.ifBlank { defaultExtension }
    }
}
