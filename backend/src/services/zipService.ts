import path from 'path';
import archiver from 'archiver';
import { Response } from 'express';
import { prisma } from '../config/prisma';
import { storageManager } from '../storage/StorageManager';
import { buildContentDisposition, sanitizeFilename } from '../utils/fileUtils';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

export interface ZipFileEntry {
  archivePath: string;
  fileId: string;
  providerType: string;
  externalChannelId: string;
  channelAccessHash: string | null;
  externalMessageId: string;
}

function deduplicateArchivePath(desired: string, used: Set<string>): string {
  if (!used.has(desired)) {
    used.add(desired);
    return desired;
  }
  const dir = path.posix.dirname(desired);
  const ext = path.posix.extname(desired);
  const base = path.posix.basename(desired, ext);
  let counter = 1;
  while (counter < 1000) {
    const candidateName = `${base} (${counter})${ext}`;
    const candidate = dir === '.' ? candidateName : `${dir}/${candidateName}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
    counter += 1;
  }
  return desired;
}

/**
 * Recursively collects all active files inside a virtual folder and its nested subfolders.
 */
export async function collectFolderZipEntries(
  userId: string,
  folderId: string,
  prefix = '',
  depth = 0
): Promise<ZipFileEntry[]> {
  if (depth > 25) return [];

  const [files, subfolders] = await Promise.all([
    prisma.file.findMany({
      where: { userId, folderId, deletedAt: null },
      include: {
        storageObject: { include: { storageChannel: true } },
      },
      orderBy: { customName: 'asc' },
    }),
    prisma.folder.findMany({
      where: { userId, parentId: folderId, deletedAt: null },
      orderBy: { name: 'asc' },
    }),
  ]);

  const entries: ZipFileEntry[] = files.map((f) => {
    const safeName = sanitizeFilename(f.customName);
    return {
      archivePath: prefix ? `${prefix}/${safeName}` : safeName,
      fileId: f.id,
      providerType: f.storageObject.providerType,
      externalChannelId: f.storageObject.externalChannelId,
      channelAccessHash: f.storageObject.storageChannel?.accessHash || null,
      externalMessageId: f.storageObject.externalMessageId,
    };
  });

  for (const sub of subfolders) {
    const safeSub = sanitizeFilename(sub.name);
    const subPrefix = prefix ? `${prefix}/${safeSub}` : safeSub;
    const nested = await collectFolderZipEntries(userId, sub.id, subPrefix, depth + 1);
    entries.push(...nested);
  }

  return entries;
}

/**
 * Streams files from StorageProvider directly into an HTTP ZIP response without buffering whole files in RAM.
 */
export async function streamEntriesAsZip(
  res: Response,
  userId: string,
  zipTitle: string,
  entries: ZipFileEntry[]
): Promise<void> {
  if (entries.length === 0) {
    throw new AppError('No hay archivos disponibles para incluir en el archivo ZIP.', 400, 'ZIP_EMPTY');
  }

  const safeZipName = `${sanitizeFilename(zipTitle).replace(/\.zip$/i, '')}.zip`;

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', buildContentDisposition(safeZipName, false));
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const archive = archiver('zip', { zlib: { level: 5 } });

  archive.on('warning', (err) => {
    logger.warn('ZIP archiver warning', { message: err.message });
  });

  archive.on('error', (err) => {
    logger.error('ZIP archiver error', { message: err.message });
    if (!res.headersSent) {
      res.status(500).json({ error: { code: 'ZIP_ERROR', message: 'Error al generar el archivo ZIP.' } });
    } else {
      res.end();
    }
  });

  archive.pipe(res);

  const usedPaths = new Set<string>();

  for (const entry of entries) {
    try {
      const provider = storageManager.getProviderByType(entry.providerType);
      const { stream } = await provider.createReadStream({
        userId,
        externalChannelId: entry.externalChannelId,
        channelAccessHash: entry.channelAccessHash,
        externalMessageId: entry.externalMessageId,
      });

      const uniqueName = deduplicateArchivePath(entry.archivePath, usedPaths);
      archive.append(stream, { name: uniqueName });
    } catch (err) {
      logger.warn('Skipping unreadable object in ZIP stream', {
        fileId: entry.fileId,
        message: (err as Error).message,
      });
    }
  }

  await archive.finalize();
}
