import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import exifr from 'exifr';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env';
import { logger } from '../utils/logger';

export interface ExtractedMediaMetadata {
  mediaWidth: number | null;
  mediaHeight: number | null;
  capturedAt: Date | null;
  exifJson: string | null;
  latitude: number | null;
  longitude: number | null;
  locationName: string | null;
  thumbnailPath: string | null;
}

const THUMBNAIL_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/tiff',
]);

export async function processImageMetadataAndThumbnail(
  filePath: string,
  mimeType: string
): Promise<ExtractedMediaMetadata> {
  const result: ExtractedMediaMetadata = {
    mediaWidth: null,
    mediaHeight: null,
    capturedAt: null,
    exifJson: null,
    latitude: null,
    longitude: null,
    locationName: null,
    thumbnailPath: null,
  };

  if (!THUMBNAIL_MIME_TYPES.has(mimeType.toLowerCase())) {
    if (mimeType.toLowerCase().startsWith('video/')) {
      result.thumbnailPath = await tryGenerateVideoThumbnail(filePath);
    }
    return result;
  }

  try {
    const image = sharp(filePath, { failOnError: false });
    const meta = await image.metadata();
    result.mediaWidth = meta.width || null;
    result.mediaHeight = meta.height || null;

    if (!fs.existsSync(env.thumbnailDir)) {
      fs.mkdirSync(env.thumbnailDir, { recursive: true });
    }
    const thumbFileName = `${uuidv4()}.webp`;
    const fullThumbPath = path.join(env.thumbnailDir, thumbFileName);

    await image
      .rotate()
      .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(fullThumbPath);

    result.thumbnailPath = thumbFileName;
  } catch (err) {
    logger.warn('Could not generate image thumbnail', { message: (err as Error).message });
  }

  try {
    const exifData = await exifr.parse(filePath, {
      gps: true,
      exif: true,
      tiff: true,
    });

    if (exifData && typeof exifData === 'object') {
      const dateRaw = exifData.DateTimeOriginal || exifData.CreateDate || exifData.ModifyDate;
      if (dateRaw instanceof Date && !Number.isNaN(dateRaw.getTime())) {
        result.capturedAt = dateRaw;
      }

      if (typeof exifData.latitude === 'number' && typeof exifData.longitude === 'number') {
        result.latitude = Number(exifData.latitude.toFixed(6));
        result.longitude = Number(exifData.longitude.toFixed(6));
        result.locationName = `${result.latitude}, ${result.longitude}`;
      }

      const cleanExif: Record<string, unknown> = {};
      const allowedKeys = [
        'Make',
        'Model',
        'LensModel',
        'ExposureTime',
        'FNumber',
        'ISO',
        'FocalLength',
        'Orientation',
        'Software',
        'ColorSpace',
        'DateTimeOriginal',
      ];
      for (const k of allowedKeys) {
        if (exifData[k] !== undefined && exifData[k] !== null) {
          cleanExif[k] = exifData[k];
        }
      }
      if (Object.keys(cleanExif).length > 0) {
        result.exifJson = JSON.stringify(cleanExif);
      }
    }
  } catch {
    // Images without EXIF (e.g. PNG/WebP screenshots) are completely normal
  }

  return result;
}

export async function tryGenerateVideoThumbnail(videoPath: string): Promise<string | null> {
  const tempFrame = path.join(env.tempDir, `vframe_${uuidv4()}.jpg`);
  try {
    await new Promise<void>((resolve, reject) => {
      execFile(
        'ffmpeg',
        ['-y', '-ss', '00:00:01', '-i', videoPath, '-frames:v', '1', '-q:v', '4', tempFrame],
        { timeout: 15000 },
        (err) => {
          if (err) reject(err);
          else resolve();
        }
      );
    });

    if (!fs.existsSync(tempFrame)) return null;
    if (!fs.existsSync(env.thumbnailDir)) {
      fs.mkdirSync(env.thumbnailDir, { recursive: true });
    }
    const thumbFileName = `${uuidv4()}.webp`;
    await sharp(tempFrame)
      .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(path.join(env.thumbnailDir, thumbFileName));
    return thumbFileName;
  } catch {
    // ffmpeg may not be installed on host; frontend client-side capture acts as fallback
    return null;
  } finally {
    if (fs.existsSync(tempFrame)) {
      fs.unlinkSync(tempFrame);
    }
  }
}

export async function saveThumbnailFromBuffer(buffer: Buffer): Promise<string> {
  if (!fs.existsSync(env.thumbnailDir)) {
    fs.mkdirSync(env.thumbnailDir, { recursive: true });
  }
  const thumbFileName = `${uuidv4()}.webp`;
  await sharp(buffer, { failOnError: false })
    .rotate()
    .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(path.join(env.thumbnailDir, thumbFileName));
  return thumbFileName;
}

/**
 * Optimizes/compresses a raster photo on disk while keeping EXIF metadata.
 * Only replaces the upload file if the compressed output is genuinely smaller.
 */
export async function compressPhotoOnDisk(
  inputPath: string,
  mimeType: string,
  quality = 82
): Promise<{ outputPath: string; sizeBytes: number; compressed: boolean }> {
  const compressible = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const origStat = fs.statSync(inputPath);
  if (!compressible.has(mimeType.toLowerCase())) {
    return { outputPath: inputPath, sizeBytes: origStat.size, compressed: false };
  }

  const clampedQuality = Math.min(95, Math.max(60, Math.round(quality)));
  const outPath = path.join(env.tempDir, `compressed_${uuidv4()}${path.extname(inputPath) || '.jpg'}`);

  try {
    let pipeline = sharp(inputPath, { failOnError: false })
      .rotate()
      .withMetadata()
      .resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true });

    const mime = mimeType.toLowerCase();
    if (mime === 'image/png') {
      pipeline = pipeline.png({ compressionLevel: 9, quality: clampedQuality, palette: true });
    } else if (mime === 'image/webp') {
      pipeline = pipeline.webp({ quality: clampedQuality });
    } else {
      pipeline = pipeline.jpeg({ quality: clampedQuality, mozjpeg: true });
    }

    await pipeline.toFile(outPath);
    const newStat = fs.statSync(outPath);

    if (newStat.size > 0 && newStat.size < origStat.size) {
      return { outputPath: outPath, sizeBytes: newStat.size, compressed: true };
    }

    fs.unlinkSync(outPath);
    return { outputPath: inputPath, sizeBytes: origStat.size, compressed: false };
  } catch {
    if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
    return { outputPath: inputPath, sizeBytes: origStat.size, compressed: false };
  }
}

export function getCacheStats(): { thumbnailFiles: number; thumbnailBytes: number; tempBytes: number } {
  const measureDir = (dir: string) => {
    if (!fs.existsSync(dir)) return { count: 0, bytes: 0 };
    let count = 0;
    let bytes = 0;
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      try {
        const st = fs.statSync(full);
        if (st.isFile()) {
          count += 1;
          bytes += st.size;
        }
      } catch {
        // ignore
      }
    }
    return { count, bytes };
  };

  const thumbs = measureDir(env.thumbnailDir);
  const tmp = measureDir(env.tempDir);
  return {
    thumbnailFiles: thumbs.count,
    thumbnailBytes: thumbs.bytes,
    tempBytes: tmp.bytes,
  };
}

export function clearTempCache(): { deletedFiles: number } {
  let deletedFiles = 0;
  if (fs.existsSync(env.tempDir)) {
    for (const entry of fs.readdirSync(env.tempDir)) {
      const full = path.join(env.tempDir, entry);
      try {
        if (fs.statSync(full).isFile()) {
          fs.unlinkSync(full);
          deletedFiles += 1;
        }
      } catch {
        // ignore
      }
    }
  }
  return { deletedFiles };
}
