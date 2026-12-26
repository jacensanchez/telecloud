import fs from 'fs';
import path from 'path';
import { env } from '../config/env';
import { storageManager } from '../storage/StorageManager';
import { logger } from '../utils/logger';

const MEDIA_CACHE_DIR = path.join(env.dataDir, 'media_cache');
const MAX_CACHEABLE_BYTES = 25 * 1024 * 1024; // Cache images & audio up to 25 MB for instant Range/preview
const MAX_TOTAL_CACHE_BYTES = 220 * 1024 * 1024; // 220 MB bounded LRU disk buffer

if (!fs.existsSync(MEDIA_CACHE_DIR)) {
  fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
}

const inFlightFetches = new Map<string, Promise<string | null>>();

function getCacheFilePath(storageObjectId: string): string {
  const safe = storageObjectId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(MEDIA_CACHE_DIR, `${safe}.bin`);
}

function evictOldCacheIfNeeded(): void {
  try {
    const entries = fs
      .readdirSync(MEDIA_CACHE_DIR)
      .map((name) => {
        const full = path.join(MEDIA_CACHE_DIR, name);
        try {
          const st = fs.statSync(full);
          if (!st.isFile()) return null;
          return { full, size: st.size, mtimeMs: st.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter((x): x is { full: string; size: number; mtimeMs: number } => Boolean(x));

    let total = entries.reduce((sum, e) => sum + e.size, 0);
    if (total <= MAX_TOTAL_CACHE_BYTES) return;

    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const entry of entries) {
      if (total <= MAX_TOTAL_CACHE_BYTES * 0.8) break;
      try {
        fs.unlinkSync(entry.full);
        total -= entry.size;
      } catch {
        // ignore race
      }
    }
  } catch {
    // ignore
  }
}

export function isEligibleForMediaBuffer(category: string, sizeBytes: number, providerType: string): boolean {
  if (providerType !== 'telegram') return false;
  if (category !== 'audio' && category !== 'photo') return false;
  return sizeBytes <= MAX_CACHEABLE_BYTES;
}

/**
 * Ensures a Telegram audio or image object is buffered on local disk for near-zero-latency
 * HTTP Range seeking, fast track switching, and instant image previews.
 * Coalesces concurrent requests for the same object into a single Telegram download.
 */
export async function ensureBufferedMediaPath(params: {
  storageObjectId: string;
  userId: string;
  providerType: string;
  externalChannelId: string;
  channelAccessHash: string | null;
  externalMessageId: string;
}): Promise<string | null> {
  const destPath = getCacheFilePath(params.storageObjectId);
  if (fs.existsSync(destPath)) {
    const st = fs.statSync(destPath);
    if (st.size > 0) {
      // Touch mtime for LRU freshness
      const now = new Date();
      fs.utimes(destPath, now, now, () => undefined);
      return destPath;
    }
  }

  const existing = inFlightFetches.get(params.storageObjectId);
  if (existing) return existing;

  const task = (async () => {
    const tempPath = `${destPath}.part_${Date.now()}`;
    try {
      const provider = storageManager.getProviderByType(params.providerType);
      const { stream } = await provider.createReadStream({
        userId: params.userId,
        externalChannelId: params.externalChannelId,
        channelAccessHash: params.channelAccessHash,
        externalMessageId: params.externalMessageId,
      });

      await new Promise<void>((resolve, reject) => {
        const ws = fs.createWriteStream(tempPath);
        stream.on('error', reject);
        ws.on('error', reject);
        ws.on('finish', resolve);
        stream.pipe(ws);
      });

      const stat = fs.statSync(tempPath);
      if (stat.size === 0) {
        fs.unlinkSync(tempPath);
        return null;
      }

      fs.renameSync(tempPath, destPath);
      evictOldCacheIfNeeded();
      return destPath;
    } catch (err) {
      if (fs.existsSync(tempPath)) {
        try {
          fs.unlinkSync(tempPath);
        } catch {
          // ignore
        }
      }
      logger.warn('Media buffer cache fill failed', {
        storageObjectId: params.storageObjectId,
        message: (err as Error).message,
      });
      return null;
    } finally {
      inFlightFetches.delete(params.storageObjectId);
    }
  })();

  inFlightFetches.set(params.storageObjectId, task);
  return task;
}

export function clearMediaBufferCache(): number {
  let deleted = 0;
  if (!fs.existsSync(MEDIA_CACHE_DIR)) return 0;
  for (const name of fs.readdirSync(MEDIA_CACHE_DIR)) {
    try {
      fs.unlinkSync(path.join(MEDIA_CACHE_DIR, name));
      deleted += 1;
    } catch {
      // ignore
    }
  }
  return deleted;
}
