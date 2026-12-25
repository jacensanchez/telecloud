import { prisma } from '../config/prisma';
import { storageManager } from '../storage/StorageManager';
import {
  classifyFileCategory,
  extractExtension,
  normalizeMimeType,
  sanitizeFilename,
} from '../utils/fileUtils';
import { sha256String } from '../utils/crypto';
import { logActivity } from './activityService';

export async function runChannelSync(userId: string, ipAddress?: string) {
  const storageCtx = await storageManager.resolveActiveStorage(userId);

  const job = await prisma.syncJob.create({
    data: {
      userId,
      storageChannelId: storageCtx.channelId,
      status: 'running',
    },
  });

  try {
    const remoteFiles = await storageCtx.provider.listChannelFiles(
      userId,
      storageCtx.externalChannelId,
      storageCtx.accessHash,
      500
    );

    const localObjects = await prisma.storageObject.findMany({
      where: {
        userId,
        storageChannelId: storageCtx.channelId,
      },
      include: { files: true },
    });

    const localByMsgId = new Map(localObjects.map((obj) => [obj.externalMessageId, obj]));
    const remoteByMsgId = new Map(remoteFiles.map((rf) => [rf.externalMessageId, rf]));

    let importedCount = 0;
    let missingRemoteCount = 0;
    let inconsistentCount = 0;
    const details: Array<{ type: string; messageId: string; name?: string }> = [];

    // 1. Detect files present in channel but absent in DB -> import metadata safely
    for (const remote of remoteFiles) {
      const existing = localByMsgId.get(remote.externalMessageId);
      if (!existing) {
        const safeName = sanitizeFilename(remote.fileName);
        const ext = extractExtension(safeName);
        const mimeType = normalizeMimeType(remote.mimeType, ext);
        const category = classifyFileCategory(mimeType, ext);
        const fallbackHash = sha256String(`${remote.externalChannelId}:${remote.externalMessageId}:${remote.sizeBytes}`);

        const newObj = await prisma.storageObject.create({
          data: {
            userId,
            storageChannelId: storageCtx.channelId,
            providerType: storageCtx.provider.providerType,
            externalChannelId: remote.externalChannelId,
            externalMessageId: remote.externalMessageId,
            externalFileId: remote.externalFileId || null,
            sha256Hash: fallbackHash,
            sizeBytes: BigInt(remote.sizeBytes),
            mimeType,
            refCount: 1,
            syncStatus: 'imported',
          },
        });

        await prisma.file.create({
          data: {
            userId,
            folderId: null,
            storageObjectId: newObj.id,
            originalName: safeName,
            customName: safeName,
            extension: ext,
            mimeType,
            category,
            sizeBytes: BigInt(remote.sizeBytes),
            sha256Hash: fallbackHash,
            capturedAt: remote.uploadedAt,
            syncStatus: 'imported',
          },
        });

        importedCount += 1;
        details.push({ type: 'imported', messageId: remote.externalMessageId, name: safeName });
      } else {
        // Reconcile previously missing object if it reappeared or verify size consistency
        if (Number(existing.sizeBytes) !== remote.sizeBytes) {
          inconsistentCount += 1;
          details.push({ type: 'size_mismatch', messageId: remote.externalMessageId, name: remote.fileName });
        }
        if (existing.syncStatus !== 'synced') {
          await prisma.storageObject.update({
            where: { id: existing.id },
            data: { syncStatus: 'synced' },
          });
          await prisma.file.updateMany({
            where: { storageObjectId: existing.id },
            data: { syncStatus: 'synced' },
          });
        }
      }
    }

    // 2. Detect objects recorded in DB but deleted externally from channel (never delete silently!)
    for (const local of localObjects) {
      if (!remoteByMsgId.has(local.externalMessageId)) {
        missingRemoteCount += 1;
        await prisma.storageObject.update({
          where: { id: local.id },
          data: { syncStatus: 'missing_remote' },
        });
        await prisma.file.updateMany({
          where: { storageObjectId: local.id },
          data: { syncStatus: 'missing_remote' },
        });
        details.push({
          type: 'missing_remote',
          messageId: local.externalMessageId,
          name: local.files[0]?.customName,
        });
      }
    }

    const finishedAt = new Date();
    const updatedJob = await prisma.syncJob.update({
      where: { id: job.id },
      data: {
        status: 'completed',
        scannedCount: remoteFiles.length,
        importedCount,
        missingRemoteCount,
        inconsistentCount,
        detailsJson: JSON.stringify(details.slice(0, 100)),
        finishedAt,
      },
    });

    await prisma.storageChannel.update({
      where: { id: storageCtx.channelId },
      data: { lastSyncedAt: finishedAt },
    });

    await logActivity({
      userId,
      action: 'sync.completed',
      resourceType: 'sync_job',
      resourceId: job.id,
      ipAddress,
      metadata: {
        scannedCount: remoteFiles.length,
        importedCount,
        missingRemoteCount,
        inconsistentCount,
      },
    });

    return updatedJob;
  } catch (err) {
    await prisma.syncJob.update({
      where: { id: job.id },
      data: {
        status: 'failed',
        detailsJson: JSON.stringify({ error: (err as Error).message }),
        finishedAt: new Date(),
      },
    });
    throw err;
  }
}

export async function exportUserCatalog(userId: string) {
  const [folders, files, albums, tags, channels, settings] = await Promise.all([
    prisma.folder.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    prisma.file.findMany({
      where: { userId },
      include: {
        storageObject: true,
        fileTags: { include: { tag: true } },
        favorites: { where: { userId } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.album.findMany({
      where: { userId },
      include: { albumFiles: true },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.tag.findMany({ where: { userId }, orderBy: { name: 'asc' } }),
    prisma.storageChannel.findMany({ where: { userId } }),
    prisma.userSetting.findUnique({ where: { userId } }),
  ]);

  return {
    schemaVersion: '1.0',
    exportedAt: new Date().toISOString(),
    application: 'TeleCloud',
    channels: channels.map((c) => ({
      id: c.id,
      providerType: c.providerType,
      externalChannelId: c.externalChannelId,
      title: c.title,
      isDefault: c.isDefault,
    })),
    folders: folders.map((f) => ({
      id: f.id,
      parentId: f.parentId,
      name: f.name,
      color: f.color,
      deletedAt: f.deletedAt,
      createdAt: f.createdAt,
    })),
    tags: tags.map((t) => ({ id: t.id, name: t.name, color: t.color })),
    albums: albums.map((a) => ({
      id: a.id,
      name: a.name,
      description: a.description,
      coverFileId: a.coverFileId,
      fileIds: a.albumFiles.map((af) => af.fileId),
    })),
    files: files.map((f) => ({
      id: f.id,
      folderId: f.folderId,
      originalName: f.originalName,
      customName: f.customName,
      extension: f.extension,
      mimeType: f.mimeType,
      category: f.category,
      sizeBytes: Number(f.sizeBytes),
      sha256Hash: f.sha256Hash,
      capturedAt: f.capturedAt,
      deletedAt: f.deletedAt,
      isFavorite: f.favorites.length > 0,
      tags: f.fileTags.map((ft) => ft.tag.name),
      storageRef: {
        providerType: f.storageObject.providerType,
        externalChannelId: f.storageObject.externalChannelId,
        externalMessageId: f.storageObject.externalMessageId,
      },
    })),
    settings: settings
      ? {
          theme: settings.theme,
          defaultView: settings.defaultView,
          language: settings.language,
          maxConcurrentTransfers: settings.maxConcurrentTransfers,
          autoDeduplicate: settings.autoDeduplicate,
        }
      : null,
  };
}

/**
 * Restores virtual organization (folders, file names/folder links, tags, albums, favorites) from a TeleCloud JSON backup.
 */
export async function restoreUserOrganization(
  userId: string,
  backup: {
    folders?: Array<{ id: string; parentId: string | null; name: string; color?: string | null }>;
    tags?: Array<{ name: string; color?: string }>;
    albums?: Array<{ name: string; description?: string | null; fileIds?: string[] }>;
    files?: Array<{
      id: string;
      folderId: string | null;
      customName: string;
      isFavorite?: boolean;
      tags?: string[];
      storageRef?: { externalChannelId: string; externalMessageId: string };
    }>;
  }
) {
  let restoredFolders = 0;
  let restoredFiles = 0;
  let restoredAlbums = 0;

  const folderIdMap = new Map<string, string>();

  // 1. Restore folders (top-down passes to respect parentId hierarchy)
  const pendingFolders = [...(backup.folders || [])];
  for (let pass = 0; pass < 10 && pendingFolders.length > 0; pass++) {
    const remaining: typeof pendingFolders = [];
    for (const f of pendingFolders) {
      if (f.parentId && !folderIdMap.has(f.parentId)) {
        const existsInDb = await prisma.folder.findFirst({ where: { id: f.parentId, userId } });
        if (!existsInDb) {
          remaining.push(f);
          continue;
        }
        folderIdMap.set(f.parentId, existsInDb.id);
      }

      const mappedParentId = f.parentId ? folderIdMap.get(f.parentId) || null : null;
      const existing = await prisma.folder.findFirst({
        where: { userId, parentId: mappedParentId, name: f.name },
      });

      if (existing) {
        folderIdMap.set(f.id, existing.id);
      } else {
        const created = await prisma.folder.create({
          data: {
            userId,
            parentId: mappedParentId,
            name: f.name,
            color: f.color || null,
          },
        });
        folderIdMap.set(f.id, created.id);
        restoredFolders += 1;
      }
    }
    pendingFolders.length = 0;
    pendingFolders.push(...remaining);
  }

  // 2. Restore tags
  const tagByName = new Map<string, string>();
  for (const t of backup.tags || []) {
    const tag = await prisma.tag.upsert({
      where: { userId_name: { userId, name: t.name } },
      update: {},
      create: { userId, name: t.name, color: t.color || '#0284c7' },
    });
    tagByName.set(tag.name, tag.id);
  }

  // 3. Re-map existing files by ID or external storage reference
  const fileIdMap = new Map<string, string>();
  for (const bf of backup.files || []) {
    let localFile = await prisma.file.findFirst({ where: { id: bf.id, userId } });

    if (!localFile && bf.storageRef) {
      localFile = await prisma.file.findFirst({
        where: {
          userId,
          storageObject: {
            externalChannelId: bf.storageRef.externalChannelId,
            externalMessageId: bf.storageRef.externalMessageId,
          },
        },
      });
    }

    if (!localFile) continue;
    fileIdMap.set(bf.id, localFile.id);

    const mappedFolderId = bf.folderId ? folderIdMap.get(bf.folderId) ?? localFile.folderId : null;
    await prisma.file.update({
      where: { id: localFile.id },
      data: {
        folderId: mappedFolderId,
        customName: sanitizeFilename(bf.customName),
      },
    });
    restoredFiles += 1;

    if (bf.isFavorite) {
      await prisma.favorite.upsert({
        where: { userId_fileId: { userId, fileId: localFile.id } },
        update: {},
        create: { userId, fileId: localFile.id },
      });
    }

    for (const tagName of bf.tags || []) {
      let tagId = tagByName.get(tagName);
      if (!tagId) {
        const createdTag = await prisma.tag.upsert({
          where: { userId_name: { userId, name: tagName } },
          update: {},
          create: { userId, name: tagName },
        });
        tagId = createdTag.id;
        tagByName.set(tagName, tagId);
      }
      await prisma.fileTag.upsert({
        where: { fileId_tagId: { fileId: localFile.id, tagId } },
        update: {},
        create: { fileId: localFile.id, tagId },
      });
    }
  }

  // 4. Restore albums
  for (const ba of backup.albums || []) {
    let album = await prisma.album.findFirst({ where: { userId, name: ba.name } });
    if (!album) {
      album = await prisma.album.create({
        data: { userId, name: ba.name, description: ba.description || null },
      });
      restoredAlbums += 1;
    }

    for (const oldFileId of ba.fileIds || []) {
      const mappedFileId = fileIdMap.get(oldFileId);
      if (!mappedFileId) continue;
      await prisma.albumFile.upsert({
        where: { albumId_fileId: { albumId: album.id, fileId: mappedFileId } },
        update: {},
        create: { albumId: album.id, fileId: mappedFileId },
      });
    }
  }

  return { restoredFolders, restoredFiles, restoredAlbums };
}
