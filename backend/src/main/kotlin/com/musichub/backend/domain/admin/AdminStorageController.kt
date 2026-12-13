package com.musichub.backend.domain.admin

import com.musichub.backend.domain.storage.StorageMigrationResultDto
import com.musichub.backend.domain.storage.StorageMigrationService
import org.springframework.http.ResponseEntity
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/admin/storage")
@PreAuthorize("hasRole('ADMIN')")
class AdminStorageController(
    private val storageMigrationService: StorageMigrationService
) {

    @PostMapping("/migrate-keys")
    fun migrateLegacyKeys(
        @RequestParam(defaultValue = "true") dryRun: Boolean,
        @RequestParam(defaultValue = "100") limit: Int
    ): ResponseEntity<StorageMigrationResultDto> {
        val result = storageMigrationService.migrateLegacyKeys(dryRun = dryRun, limit = limit)
        return ResponseEntity.ok(result)
    }
}
