-- Add user preference for optional photo compression on upload

ALTER TABLE `user_settings`
  ADD COLUMN `compress_photos_on_upload` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `photo_compression_quality` INTEGER NOT NULL DEFAULT 82;
