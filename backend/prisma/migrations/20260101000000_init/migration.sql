-- TeleCloud Initial MySQL 8.4 Schema Migration

CREATE TABLE `users` (
    `id` VARCHAR(36) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` VARCHAR(32) NOT NULL DEFAULT 'user',
    `avatar_url` VARCHAR(512) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `user_sessions` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `refresh_token_hash` VARCHAR(128) NOT NULL,
    `user_agent` VARCHAR(512) NULL,
    `ip_address` VARCHAR(64) NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `user_sessions_refresh_token_hash_key`(`refresh_token_hash`),
    INDEX `user_sessions_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `user_sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `telegram_accounts` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `phone_number` VARCHAR(32) NOT NULL,
    `telegram_user_id` VARCHAR(64) NULL,
    `username` VARCHAR(128) NULL,
    `first_name` VARCHAR(128) NULL,
    `last_name` VARCHAR(128) NULL,
    `is_premium` BOOLEAN NOT NULL DEFAULT false,
    `encrypted_session` TEXT NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'connected',
    `last_connected_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `telegram_accounts_user_id_key`(`user_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `telegram_accounts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `storage_channels` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `telegram_account_id` VARCHAR(36) NULL,
    `provider_type` VARCHAR(32) NOT NULL DEFAULT 'telegram',
    `external_channel_id` VARCHAR(128) NOT NULL,
    `access_hash` VARCHAR(128) NULL,
    `title` VARCHAR(255) NOT NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `last_synced_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `storage_channels_user_id_provider_type_external_channel_id_key`(`user_id`, `provider_type`, `external_channel_id`),
    INDEX `storage_channels_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `storage_channels_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `storage_channels_telegram_account_id_fkey` FOREIGN KEY (`telegram_account_id`) REFERENCES `telegram_accounts`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `folders` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `parent_id` VARCHAR(36) NULL,
    `name` VARCHAR(255) NOT NULL,
    `color` VARCHAR(32) NULL,
    `deleted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    INDEX `folders_user_id_parent_id_deleted_at_idx`(`user_id`, `parent_id`, `deleted_at`),
    PRIMARY KEY (`id`),
    CONSTRAINT `folders_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `folders_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `folders`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `storage_objects` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `storage_channel_id` VARCHAR(36) NULL,
    `provider_type` VARCHAR(32) NOT NULL DEFAULT 'mock',
    `external_channel_id` VARCHAR(128) NOT NULL,
    `external_message_id` VARCHAR(128) NOT NULL,
    `external_file_id` VARCHAR(255) NULL,
    `sha256_hash` VARCHAR(64) NOT NULL,
    `size_bytes` BIGINT NOT NULL,
    `mime_type` VARCHAR(191) NOT NULL,
    `ref_count` INTEGER NOT NULL DEFAULT 1,
    `is_encrypted` BOOLEAN NOT NULL DEFAULT false,
    `encryption_algo` VARCHAR(64) NULL,
    `sync_status` VARCHAR(32) NOT NULL DEFAULT 'synced',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    INDEX `storage_objects_user_id_sha256_hash_idx`(`user_id`, `sha256_hash`),
    INDEX `storage_objects_storage_channel_id_external_message_id_idx`(`storage_channel_id`, `external_message_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `storage_objects_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `storage_objects_storage_channel_id_fkey` FOREIGN KEY (`storage_channel_id`) REFERENCES `storage_channels`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `files` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `folder_id` VARCHAR(36) NULL,
    `storage_object_id` VARCHAR(36) NOT NULL,
    `original_name` VARCHAR(255) NOT NULL,
    `custom_name` VARCHAR(255) NOT NULL,
    `extension` VARCHAR(32) NOT NULL DEFAULT '',
    `mime_type` VARCHAR(191) NOT NULL,
    `category` VARCHAR(32) NOT NULL DEFAULT 'other',
    `size_bytes` BIGINT NOT NULL,
    `sha256_hash` VARCHAR(64) NOT NULL,
    `media_width` INTEGER NULL,
    `media_height` INTEGER NULL,
    `media_duration` DOUBLE NULL,
    `captured_at` DATETIME(3) NULL,
    `exif_json` TEXT NULL,
    `location_name` VARCHAR(255) NULL,
    `latitude` DOUBLE NULL,
    `longitude` DOUBLE NULL,
    `thumbnail_path` VARCHAR(512) NULL,
    `sync_status` VARCHAR(32) NOT NULL DEFAULT 'synced',
    `deleted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    INDEX `files_user_id_folder_id_deleted_at_idx`(`user_id`, `folder_id`, `deleted_at`),
    INDEX `files_user_id_category_deleted_at_idx`(`user_id`, `category`, `deleted_at`),
    INDEX `files_user_id_sha256_hash_idx`(`user_id`, `sha256_hash`),
    INDEX `files_user_id_captured_at_idx`(`user_id`, `captured_at`),
    PRIMARY KEY (`id`),
    CONSTRAINT `files_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `files_folder_id_fkey` FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `files_storage_object_id_fkey` FOREIGN KEY (`storage_object_id`) REFERENCES `storage_objects`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `albums` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(180) NOT NULL,
    `description` TEXT NULL,
    `cover_file_id` VARCHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    INDEX `albums_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `albums_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `album_files` (
    `id` VARCHAR(36) NOT NULL,
    `album_id` VARCHAR(36) NOT NULL,
    `file_id` VARCHAR(36) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `added_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `album_files_album_id_file_id_key`(`album_id`, `file_id`),
    INDEX `album_files_file_id_idx`(`file_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `album_files_album_id_fkey` FOREIGN KEY (`album_id`) REFERENCES `albums`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `album_files_file_id_fkey` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tags` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(64) NOT NULL,
    `color` VARCHAR(32) NOT NULL DEFAULT '#0284c7',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `tags_user_id_name_key`(`user_id`, `name`),
    PRIMARY KEY (`id`),
    CONSTRAINT `tags_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `file_tags` (
    `id` VARCHAR(36) NOT NULL,
    `file_id` VARCHAR(36) NOT NULL,
    `tag_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `file_tags_file_id_tag_id_key`(`file_id`, `tag_id`),
    INDEX `file_tags_tag_id_idx`(`tag_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `file_tags_file_id_fkey` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `file_tags_tag_id_fkey` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `favorites` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `file_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `favorites_user_id_file_id_key`(`user_id`, `file_id`),
    INDEX `favorites_file_id_idx`(`file_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `favorites_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `favorites_file_id_fkey` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `upload_tasks` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(191) NOT NULL,
    `total_bytes` BIGINT NOT NULL,
    `uploaded_bytes` BIGINT NOT NULL DEFAULT 0,
    `status` VARCHAR(32) NOT NULL DEFAULT 'queued',
    `error_message` TEXT NULL,
    `retry_count` INTEGER NOT NULL DEFAULT 0,
    `folder_id` VARCHAR(36) NULL,
    `resulting_file_id` VARCHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    INDEX `upload_tasks_user_id_status_idx`(`user_id`, `status`),
    PRIMARY KEY (`id`),
    CONSTRAINT `upload_tasks_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sync_jobs` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `storage_channel_id` VARCHAR(36) NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'running',
    `scanned_count` INTEGER NOT NULL DEFAULT 0,
    `imported_count` INTEGER NOT NULL DEFAULT 0,
    `missing_remote_count` INTEGER NOT NULL DEFAULT 0,
    `inconsistent_count` INTEGER NOT NULL DEFAULT 0,
    `details_json` TEXT NULL,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finished_at` DATETIME(3) NULL,
    INDEX `sync_jobs_user_id_started_at_idx`(`user_id`, `started_at`),
    PRIMARY KEY (`id`),
    CONSTRAINT `sync_jobs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `sync_jobs_storage_channel_id_fkey` FOREIGN KEY (`storage_channel_id`) REFERENCES `storage_channels`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `activity_logs` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NULL,
    `action` VARCHAR(100) NOT NULL,
    `resource_type` VARCHAR(64) NULL,
    `resource_id` VARCHAR(64) NULL,
    `severity` VARCHAR(16) NOT NULL DEFAULT 'info',
    `ip_address` VARCHAR(64) NULL,
    `metadata_json` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `activity_logs_user_id_created_at_idx`(`user_id`, `created_at`),
    INDEX `activity_logs_action_idx`(`action`),
    PRIMARY KEY (`id`),
    CONSTRAINT `activity_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `user_settings` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `theme` VARCHAR(16) NOT NULL DEFAULT 'system',
    `default_view` VARCHAR(16) NOT NULL DEFAULT 'grid',
    `language` VARCHAR(16) NOT NULL DEFAULT 'es',
    `max_concurrent_transfers` INTEGER NOT NULL DEFAULT 3,
    `auto_deduplicate` BOOLEAN NOT NULL DEFAULT true,
    `cache_max_mb` INTEGER NOT NULL DEFAULT 512,
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `user_settings_user_id_key`(`user_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `user_settings_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
