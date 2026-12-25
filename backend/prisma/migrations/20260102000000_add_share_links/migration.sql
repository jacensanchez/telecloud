-- Add secure share_links table for file and folder sharing

CREATE TABLE `share_links` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `token` VARCHAR(64) NOT NULL,
    `resource_type` VARCHAR(16) NOT NULL,
    `file_id` VARCHAR(36) NULL,
    `folder_id` VARCHAR(36) NULL,
    `title` VARCHAR(255) NULL,
    `password_hash` VARCHAR(255) NULL,
    `allow_download` BOOLEAN NOT NULL DEFAULT true,
    `expires_at` DATETIME(3) NULL,
    `max_access_count` INTEGER NULL,
    `access_count` INTEGER NOT NULL DEFAULT 0,
    `revoked_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `share_links_token_key`(`token`),
    INDEX `share_links_user_id_created_at_idx`(`user_id`, `created_at`),
    INDEX `share_links_file_id_idx`(`file_id`),
    INDEX `share_links_folder_id_idx`(`folder_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `share_links_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `share_links_file_id_fkey` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `share_links_folder_id_fkey` FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
