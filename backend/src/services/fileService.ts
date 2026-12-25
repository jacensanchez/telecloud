import fs from 'fs';
import path from 'path';
import { File, Folder, StorageObject, Tag } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { storageManager } from '../storage/StorageManager';
import { computeFileSha256 } from '../utils/crypto';
import { AppError } from '../utils/errors';
import {
  classifyFileCategory,
  extractExtension,
  normalizeMimeType,
  sanitizeFilename,
  sanitizeFolderName,
} from '../utils/fileUtils';
import { safeUnlink } from '../middleware/upload';
import { compressPhotoOnDisk, processImageMetadataAndThumbnail } from './mediaService';
import { logActivity } from './activityService';

export interface SerializedFile {
  id: string;
  folderId: string | null;
  storageObjectId: string;
  originalName: string;
  customName: string;
  extension: string;
  mimeType: string;
  category: string;
  sizeBytes: number;
  sha256Hash: string;
  mediaWidth: number | null;
  mediaHeight: number | null;
  mediaDuration: number | null;
  capturedAt: string | null;
  exif: Record<string, unknown> | null;
  locationName: string | null;
  latitude: number | null;
  longitude: number | null;
  hasThumbnail: boolean;
  syncStatus: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isFavorite: boolean;
  tags: Array<{ id: string; name: string; color: string }>;
  storage: {
    providerType: string;
    externalChannelId: string;
    externalMessageId: string;
    refCount: number;
    isEncrypted: boolean;
  };
}

type FileWithRelations = File & {
  storageObject: StorageObject;
  favorites?: Array<{ id: string }>;
  fileTags?: Array<{ tag: Tag }>;
};

export function serializeFile(file: FileWithRelations): SerializedFile {
  let exif: Record<string, unknown> | null = null;
  if (file.exifJson) {
    try {
      exif = JSON.parse(file.exifJson) as Record<string, unknown>;
    } catch {
      exif = null;
    }
  }

  return {
    id: file.id,
    folderId: file.folderId,
    storageObjectId: file.storageObjectId,
    originalName: file.originalName,
    customName: file.customName,
    extension: file.extension,
    mimeType: file.mimeType,
    category: file.category,
    sizeBytes: Number(file.sizeBytes),
    sha256Hash: file.sha256Hash,
    mediaWidth: file.mediaWidth,
    mediaHeight: file.mediaHeight,
    mediaDuration: file.mediaDuration,
    capturedAt: file.capturedAt ? file.capturedAt.toISOString() : null,
    exif,
    locationName: file.locationName,
    latitude: file.latitude,
    longitude: file.longitude,
    hasThumbnail: Boolean(file.thumbnailPath),
    syncStatus: file.syncStatus,
    deletedAt: file.deletedAt ? file.deletedAt.toISOString() : null,
    createdAt: file.createdAt.toISOString(),
    updatedAt: file.updatedAt.toISOString(),
    isFavorite: Boolean(file.favorites && file.favorites.length > 0),
    tags: (file.fileTags || []).map((ft) => ({
      id: ft.tag.id,
      name: ft.tag.name,
      color: ft.tag.color,
    })),
    storage: {
      providerType: file.storageObject.providerType,
      externalChannelId: file.storageObject.externalChannelId,
      externalMessageId: file.storageObject.externalMessageId,
      refCount: file.storageObject.refCount,
      isEncrypted: file.storageObject.isEncrypted,
    },
  };
}

/**
 * Resolves or creates nested virtual folders for browser directory uploads (webkitRelativePath).
 */
export async function resolveOrCreateFolderPath(
  userId: string,
  baseFolderId: string | null,
  relativePath?: string
): Promise<string | null> {
  if (!relativePath) return baseFolderId;

  const segments = relativePath
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  // Drop the final filename segment if relativePath includes it
  if (segments.length <= 1) return baseFolderId;
  const folderSegments = segments.slice(0, -1);

  let currentParentId = baseFolderId;
  for (const rawSeg of folderSegments) {
    const cleanName = sanitizeFolderName(rawSeg);
    if (!cleanName) continue;

    let folder: Folder | null = await prisma.folder.findFirst({
      where: {
        userId,
        parentId: currentParentId,
        name: cleanName,
        deletedAt: null,
      },
    });

    if (!folder) {
      folder = await prisma.folder.create({
        data: {
          userId,
          parentId: currentParentId,
          name: cleanName,
        },
      });
    }
    currentParentId = folder.id;
  }

  return currentParentId;
}

export async function getFolderBreadcrumbs(
  userId: string,
  folderId: string | null
): Promise<Array<{ id: string; name: string }>> {
  const trail: Array<{ id: string; name: string }> = [];
  let currentId = folderId;
  let guard = 0;

  while (currentId && guard < 30) {
    const folder = await prisma.folder.findFirst({
      where: { id: currentId, userId },
      select: { id: true, name: true, parentId: true },
    });
    if (!folder) break;
    trail.unshift({ id: folder.id, name: folder.name });
    currentId = folder.parentId;
    guard += 1;
  }

  return trail;
}

export async function uploadSingleFile(params: {
  userId: string;
  tempFilePath: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  folderId: string | null;
  relativePath?: string;
  compressPhotos?: boolean;
  ipAddress?: string;
}): Promise<{ file: SerializedFile; deduplicated: boolean; compressed: boolean; providerType: string }> {
  const safeName = sanitizeFilename(params.originalName);
  const ext = extractExtension(safeName);
  const mimeType = normalizeMimeType(params.mimeType, ext);
  const category = classifyFileCategory(mimeType, ext);

  const storageCtx = await storageManager.resolveActiveStorage(params.userId);

  if (params.sizeBytes > storageCtx.maxFileSizeBytes) {
    await safeUnlink(params.tempFilePath);
    throw new AppError(
      `El archivo supera el límite permitido (${Math.round(storageCtx.maxFileSizeBytes / (1024 * 1024 * 1024))} GB).`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  const uploadTask = await prisma.uploadTask.create({
    data: {
      userId: params.userId,
      fileName: safeName,
      mimeType,
      totalBytes: BigInt(params.sizeBytes),
      uploadedBytes: BigInt(0),
      status: 'uploading',
      folderId: params.folderId,
    },
  });

  let compressedTempPath: string | null = null;

  try {
    const targetFolderId = await resolveOrCreateFolderPath(
      params.userId,
      params.folderId,
      params.relativePath
    );

    if (targetFolderId) {
      const folderExists = await prisma.folder.findFirst({
        where: { id: targetFolderId, userId: params.userId, deletedAt: null },
      });
      if (!folderExists) {
        throw new AppError('La carpeta de destino no existe.', 404, 'FOLDER_NOT_FOUND');
      }
    }

    const settings = await prisma.userSetting.findUnique({ where: { userId: params.userId } });
    const autoDeduplicate = settings ? settings.autoDeduplicate : true;
    const shouldCompressPhoto =
      category === 'photo' &&
      (params.compressPhotos !== undefined
        ? params.compressPhotos
        : Boolean(settings?.compressPhotosOnUpload));

    // Extract original EXIF & thumbnail before optional compression
    const mediaMeta = await processImageMetadataAndThumbnail(params.tempFilePath, mimeType);

    let effectiveFilePath = params.tempFilePath;
    let effectiveSizeBytes = params.sizeBytes;
    let compressed = false;

    if (shouldCompressPhoto) {
      const comp = await compressPhotoOnDisk(
        params.tempFilePath,
        mimeType,
        settings?.photoCompressionQuality ?? 82
      );
      effectiveFilePath = comp.outputPath;
      effectiveSizeBytes = comp.sizeBytes;
      compressed = comp.compressed;
      if (comp.outputPath !== params.tempFilePath) {
        compressedTempPath = comp.outputPath;
      }
    }

    const sha256Hash = await computeFileSha256(effectiveFilePath);

    let storageObject: StorageObject | null = null;
    let deduplicated = false;

    if (autoDeduplicate) {
      const existingObj = await prisma.storageObject.findFirst({
        where: {
          userId: params.userId,
          sha256Hash,
          providerType: storageCtx.provider.providerType,
          syncStatus: 'synced',
        },
      });

      if (existingObj) {
        const existsRemotely = await storageCtx.provider.checkObjectExists({
          userId: params.userId,
          externalChannelId: existingObj.externalChannelId,
          channelAccessHash: storageCtx.accessHash,
          externalMessageId: existingObj.externalMessageId,
        });
        if (existsRemotely) {
          storageObject = await prisma.storageObject.update({
            where: { id: existingObj.id },
            data: { refCount: { increment: 1 } },
          });
          deduplicated = true;
        }
      }
    }

    if (!storageObject) {
      const uploaded = await storageCtx.provider.uploadFile({
        userId: params.userId,
        channelExternalId: storageCtx.externalChannelId,
        channelAccessHash: storageCtx.accessHash,
        filePath: effectiveFilePath,
        fileName: safeName,
        mimeType,
        sizeBytes: effectiveSizeBytes,
        sha256Hash,
        forceDocument: true, // Always preserve exact uploaded bytes (original or user-compressed)
      });

      storageObject = await prisma.storageObject.create({
        data: {
          userId: params.userId,
          storageChannelId: storageCtx.channelId,
          providerType: uploaded.providerType,
          externalChannelId: uploaded.externalChannelId,
          externalMessageId: uploaded.externalMessageId,
          externalFileId: uploaded.externalFileId || null,
          sha256Hash,
          sizeBytes: BigInt(effectiveSizeBytes),
          mimeType,
          refCount: 1,
          syncStatus: 'synced',
        },
      });
    }

    const createdFile = await prisma.file.create({
      data: {
        userId: params.userId,
        folderId: targetFolderId,
        storageObjectId: storageObject.id,
        originalName: safeName,
        customName: safeName,
        extension: ext,
        mimeType,
        category,
        sizeBytes: BigInt(effectiveSizeBytes),
        sha256Hash,
        mediaWidth: mediaMeta.mediaWidth,
        mediaHeight: mediaMeta.mediaHeight,
        capturedAt: mediaMeta.capturedAt,
        exifJson: mediaMeta.exifJson,
        locationName: mediaMeta.locationName,
        latitude: mediaMeta.latitude,
        longitude: mediaMeta.longitude,
        thumbnailPath: mediaMeta.thumbnailPath,
        syncStatus: 'synced',
      },
      include: {
        storageObject: true,
        favorites: { where: { userId: params.userId }, select: { id: true } },
        fileTags: { include: { tag: true } },
      },
    });

    await prisma.uploadTask.update({
      where: { id: uploadTask.id },
      data: {
        status: 'completed',
        uploadedBytes: BigInt(effectiveSizeBytes),
        resultingFileId: createdFile.id,
      },
    });

    await logActivity({
      userId: params.userId,
      action: 'file.upload',
      resourceType: 'file',
      resourceId: createdFile.id,
      ipAddress: params.ipAddress,
      metadata: {
        name: safeName,
        sizeBytes: effectiveSizeBytes,
        compressed,
        deduplicated,
        providerType: storageObject.providerType,
      },
    });

    return {
      file: serializeFile(createdFile),
      deduplicated,
      compressed,
      providerType: storageObject.providerType,
    };
  } catch (err) {
    await prisma.uploadTask.update({
      where: { id: uploadTask.id },
      data: {
        status: 'failed',
        errorMessage: (err as Error).message,
      },
    });
    throw err;
  } finally {
    await safeUnlink(params.tempFilePath);
    if (compressedTempPath) {
      await safeUnlink(compressedTempPath);
    }
  }
}

/**
 * Logical copy: shares the underlying StorageObject and increments refCount without re-uploading to Telegram.
 */
export async function copyFileLogical(
  userId: string,
  fileId: string,
  targetFolderId: string | null,
  customName?: string
): Promise<SerializedFile> {
  const source = await prisma.file.findFirst({
    where: { id: fileId, userId, deletedAt: null },
    include: { storageObject: true },
  });

  if (!source) {
    throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');
  }

  if (targetFolderId) {
    const folder = await prisma.folder.findFirst({
      where: { id: targetFolderId, userId, deletedAt: null },
    });
    if (!folder) {
      throw new AppError('Carpeta de destino no encontrada.', 404, 'FOLDER_NOT_FOUND');
    }
  }

  const copyName = sanitizeFilename(customName || `Copia de ${source.customName}`);

  const copied = await prisma.$transaction(async (tx) => {
    await tx.storageObject.update({
      where: { id: source.storageObjectId },
      data: { refCount: { increment: 1 } },
    });

    return tx.file.create({
      data: {
        userId,
        folderId: targetFolderId,
        storageObjectId: source.storageObjectId,
        originalName: source.originalName,
        customName: copyName,
        extension: source.extension,
        mimeType: source.mimeType,
        category: source.category,
        sizeBytes: source.sizeBytes,
        sha256Hash: source.sha256Hash,
        mediaWidth: source.mediaWidth,
        mediaHeight: source.mediaHeight,
        mediaDuration: source.mediaDuration,
        capturedAt: source.capturedAt,
        exifJson: source.exifJson,
        locationName: source.locationName,
        latitude: source.latitude,
        longitude: source.longitude,
        thumbnailPath: source.thumbnailPath,
        syncStatus: source.syncStatus,
      },
      include: {
        storageObject: true,
        favorites: { where: { userId }, select: { id: true } },
        fileTags: { include: { tag: true } },
      },
    });
  });

  return serializeFile(copied);
}

/**
 * Permanently deletes a file record. Only deletes the remote Telegram/Mock StorageObject
 * when its active reference count reaches zero.
 */
export async function permanentlyDeleteFile(userId: string, fileId: string, ipAddress?: string): Promise<void> {
  const file = await prisma.file.findFirst({
    where: { id: fileId, userId },
    include: {
      storageObject: {
        include: { storageChannel: true },
      },
    },
  });

  if (!file) {
    throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');
  }

  const remainingRefs = await prisma.$transaction(async (tx) => {
    await tx.file.delete({ where: { id: file.id } });
    const count = await tx.file.count({
      where: { storageObjectId: file.storageObjectId },
    });

    if (count === 0) {
      await tx.storageObject.delete({ where: { id: file.storageObjectId } });
    } else {
      await tx.storageObject.update({
        where: { id: file.storageObjectId },
        data: { refCount: count },
      });
    }
    return count;
  });

  if (remainingRefs === 0) {
    const provider = storageManager.getProviderByType(file.storageObject.providerType);
    try {
      await provider.deleteFile({
        userId,
        externalChannelId: file.storageObject.externalChannelId,
        channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
        externalMessageId: file.storageObject.externalMessageId,
      });
    } catch {
      // Remote object may already have been deleted externally
    }

    if (file.thumbnailPath) {
      const thumbFull = path.join(env.thumbnailDir, file.thumbnailPath);
      if (fs.existsSync(thumbFull)) {
        await safeUnlink(thumbFull);
      }
    }
  }

  await logActivity({
    userId,
    action: 'file.permanent_delete',
    resourceType: 'file',
    resourceId: file.id,
    severity: 'security',
    ipAddress,
    metadata: {
      name: file.customName,
      remoteDeleted: remainingRefs === 0,
      remainingRefs,
    },
  });
}
