import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { Router, Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { requireAuth, requireCsrf } from '../middleware/auth';
import { safeUnlink, uploadMiddleware } from '../middleware/upload';
import { storageManager } from '../storage/StorageManager';
import {
  copyFileLogical,
  permanentlyDeleteFile,
  serializeFile,
  uploadSingleFile,
} from '../services/fileService';
import { saveThumbnailFromBuffer } from '../services/mediaService';
import { ensureBufferedMediaPath, isEligibleForMediaBuffer } from '../services/streamCacheService';
import { streamEntriesAsZip } from '../services/zipService';
import { AppError } from '../utils/errors';
import { buildContentDisposition, sanitizeFilename } from '../utils/fileUtils';
import { logActivity } from '../services/activityService';

const thumbUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

const router = Router();
router.use(requireAuth, requireCsrf);

const FILE_CATEGORIES = ['photo', 'video', 'audio', 'document', 'other'] as const;

const updateFileSchema = z.object({
  customName: z.string().trim().min(1).max(240).optional(),
  folderId: z.string().uuid().nullable().optional(),
  category: z.enum(FILE_CATEGORIES).optional(),
});

const copyFileSchema = z.object({
  folderId: z.string().uuid().nullable().optional(),
  customName: z.string().trim().min(1).max(240).optional(),
});

const batchSchema = z.object({
  action: z.enum([
    'move',
    'trash',
    'restore',
    'favorite',
    'unfavorite',
    'permanent_delete',
    'classify',
    'add_tag',
  ]),
  fileIds: z.array(z.string().uuid()).min(1).max(200),
  targetFolderId: z.string().uuid().nullable().optional(),
  category: z.enum(FILE_CATEGORIES).optional(),
  tagId: z.string().uuid().optional(),
  tagName: z.string().trim().min(1).max(64).optional(),
  tagColor: z.string().trim().max(32).optional(),
  confirm: z.boolean().optional(),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const folderIdParam = req.query.folderId as string | undefined;
    const category = req.query.category as string | undefined;
    const search = (req.query.search as string | undefined)?.trim();
    const extension = (req.query.extension as string | undefined)?.trim().toLowerCase().replace(/^\./, '');
    const tagId = req.query.tagId as string | undefined;
    const favoritesOnly = req.query.favorites === 'true';
    const recent = req.query.recent === 'true';
    const trash = req.query.trash === 'true';
    const dateFrom = req.query.dateFrom as string | undefined;
    const dateTo = req.query.dateTo as string | undefined;
    const sortBy = (req.query.sortBy as string) || (recent ? 'updatedAt' : 'createdAt');
    const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 60)));

    const where: Prisma.FileWhereInput = {
      userId,
      deletedAt: trash ? { not: null } : null,
    };

    if (!trash && !search && !favoritesOnly && !recent && !category && !tagId && folderIdParam !== undefined) {
      where.folderId = folderIdParam === 'root' || folderIdParam === '' ? null : folderIdParam;
    }

    if (category && category !== 'all') {
      where.category = category;
    }

    if (extension) {
      where.extension = extension;
    }

    if (tagId) {
      where.fileTags = { some: { tagId } };
    }

    if (favoritesOnly) {
      where.favorites = { some: { userId } };
    }

    if (search) {
      where.OR = [
        { customName: { contains: search } },
        { originalName: { contains: search } },
        { extension: { contains: search.toLowerCase() } },
        { fileTags: { some: { tag: { name: { contains: search } } } } },
      ];
    }

    if (dateFrom || dateTo) {
      where.createdAt = {
        ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
        ...(dateTo ? { lte: new Date(dateTo) } : {}),
      };
    }

    const orderByMap: Record<string, Prisma.FileOrderByWithRelationInput> = {
      name: { customName: sortDir },
      date: { createdAt: sortDir },
      createdAt: { createdAt: sortDir },
      updatedAt: { updatedAt: sortDir },
      capturedAt: { capturedAt: sortDir },
      size: { sizeBytes: sortDir },
      type: { mimeType: sortDir },
    };

    const orderBy = orderByMap[sortBy] || { createdAt: 'desc' };

    const [total, items] = await Promise.all([
      prisma.file.count({ where }),
      prisma.file.findMany({
        where,
        include: {
          storageObject: true,
          favorites: { where: { userId }, select: { id: true } },
          fileTags: { include: { tag: true } },
        },
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({
      files: items.map(serializeFile),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/duplicates', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const files = await prisma.file.findMany({
      where: { userId, deletedAt: null },
      include: {
        storageObject: true,
        favorites: { where: { userId }, select: { id: true } },
        fileTags: { include: { tag: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const grouped = new Map<string, typeof files>();
    for (const f of files) {
      const arr = grouped.get(f.sha256Hash) || [];
      arr.push(f);
      grouped.set(f.sha256Hash, arr);
    }

    const duplicateGroups = Array.from(grouped.entries())
      .filter(([, list]) => list.length > 1)
      .map(([sha256Hash, list]) => ({
        sha256Hash,
        count: list.length,
        sizeBytes: Number(list[0].sizeBytes),
        files: list.map(serializeFile),
      }));

    res.json({ duplicateGroups });
  } catch (err) {
    next(err);
  }
});

router.get('/media', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const type = (req.query.type as string) || 'all'; // all | photo | video
    const favoritesOnly = req.query.favorites === 'true';
    const dateFrom = req.query.dateFrom as string | undefined;
    const dateTo = req.query.dateTo as string | undefined;

    const categories = type === 'photo' ? ['photo'] : type === 'video' ? ['video'] : ['photo', 'video'];

    const where: Prisma.FileWhereInput = {
      userId,
      deletedAt: null,
      category: { in: categories },
      ...(favoritesOnly ? { favorites: { some: { userId } } } : {}),
      ...(dateFrom || dateTo
        ? {
            createdAt: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo ? { lte: new Date(dateTo) } : {}),
            },
          }
        : {}),
    };

    const items = await prisma.file.findMany({
      where,
      include: {
        storageObject: true,
        favorites: { where: { userId }, select: { id: true } },
        fileTags: { include: { tag: true } },
      },
      orderBy: [{ capturedAt: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });

    res.json({ items: items.map(serializeFile) });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/upload',
  uploadMiddleware.array('files', 50),
  async (req: Request, res: Response, next: NextFunction) => {
    const uploadedFiles = (req.files as Express.Multer.File[]) || [];
    try {
      if (uploadedFiles.length === 0) {
        throw new AppError('No se recibió ningún archivo para subir.', 400, 'NO_FILES');
      }

      const userId = req.user!.userId;
      const folderIdRaw = (req.body.folderId as string | undefined)?.trim();
      const folderId = folderIdRaw && folderIdRaw !== 'root' ? folderIdRaw : null;

      let relativePaths: string[] = [];
      if (req.body.relativePaths) {
        try {
          const parsed = JSON.parse(req.body.relativePaths);
          if (Array.isArray(parsed)) relativePaths = parsed.map(String);
        } catch {
          relativePaths = [String(req.body.relativePaths)];
        }
      } else if (req.body.relativePath) {
        relativePaths = [String(req.body.relativePath)];
      }

      const compressRaw = req.body.compressPhotos as string | undefined;
      const compressPhotos =
        compressRaw === 'true' ? true : compressRaw === 'false' ? false : undefined;

      const results = [];
      for (let i = 0; i < uploadedFiles.length; i++) {
        const mf = uploadedFiles[i];
        // Decode UTF-8 originalname cleanly (multer often decodes Latin1)
        const originalName = Buffer.from(mf.originalname, 'latin1').toString('utf8');
        const outcome = await uploadSingleFile({
          userId,
          tempFilePath: mf.path,
          originalName,
          mimeType: mf.mimetype,
          sizeBytes: mf.size,
          folderId,
          relativePath: relativePaths[i],
          compressPhotos,
          ipAddress: req.ip,
        });
        results.push(outcome);
      }

      res.status(201).json({
        uploaded: results,
        count: results.length,
      });
    } catch (err) {
      // Cleanup any remaining temp files on failure
      await Promise.all(uploadedFiles.map((f) => safeUnlink(f.path)));
      next(err);
    }
  }
);

router.post('/batch', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const { action, fileIds, targetFolderId, category, tagId, tagName, tagColor, confirm } =
      batchSchema.parse(req.body);

    if (action === 'move') {
      if (targetFolderId) {
        const folder = await prisma.folder.findFirst({
          where: { id: targetFolderId, userId, deletedAt: null },
        });
        if (!folder) throw new AppError('Carpeta de destino no encontrada.', 404, 'FOLDER_NOT_FOUND');
      }
      await prisma.file.updateMany({
        where: { id: { in: fileIds }, userId, deletedAt: null },
        data: { folderId: targetFolderId ?? null },
      });
    } else if (action === 'classify') {
      if (!category) {
        throw new AppError('Debe indicar una categoría válida.', 400, 'CATEGORY_REQUIRED');
      }
      await prisma.file.updateMany({
        where: { id: { in: fileIds }, userId, deletedAt: null },
        data: { category },
      });
    } else if (action === 'add_tag') {
      let resolvedTagId = tagId;
      if (!resolvedTagId && tagName) {
        const tag = await prisma.tag.upsert({
          where: { userId_name: { userId, name: tagName } },
          update: { ...(tagColor ? { color: tagColor } : {}) },
          create: { userId, name: tagName, color: tagColor || '#0284c7' },
        });
        resolvedTagId = tag.id;
      }
      if (!resolvedTagId) {
        throw new AppError('Debe indicar tagId o tagName.', 400, 'TAG_REQUIRED');
      }
      for (const fileId of fileIds) {
        const exists = await prisma.file.findFirst({ where: { id: fileId, userId }, select: { id: true } });
        if (!exists) continue;
        await prisma.fileTag.upsert({
          where: { fileId_tagId: { fileId, tagId: resolvedTagId } },
          update: {},
          create: { fileId, tagId: resolvedTagId },
        });
      }
    } else if (action === 'trash') {
      await prisma.file.updateMany({
        where: { id: { in: fileIds }, userId, deletedAt: null },
        data: { deletedAt: new Date() },
      });
    } else if (action === 'restore') {
      await prisma.file.updateMany({
        where: { id: { in: fileIds }, userId, deletedAt: { not: null } },
        data: { deletedAt: null },
      });
    } else if (action === 'favorite') {
      for (const fileId of fileIds) {
        const exists = await prisma.file.findFirst({ where: { id: fileId, userId }, select: { id: true } });
        if (!exists) continue;
        await prisma.favorite.upsert({
          where: { userId_fileId: { userId, fileId } },
          update: {},
          create: { userId, fileId },
        });
      }
    } else if (action === 'unfavorite') {
      await prisma.favorite.deleteMany({
        where: { userId, fileId: { in: fileIds } },
      });
    } else if (action === 'permanent_delete') {
      if (!confirm) {
        throw new AppError('Se requiere confirmación para eliminar definitivamente los archivos.', 400, 'CONFIRMATION_REQUIRED');
      }
      for (const fileId of fileIds) {
        await permanentlyDeleteFile(userId, fileId, req.ip);
      }
    }

    res.json({ ok: true, count: fileIds.length });
  } catch (err) {
    next(err);
  }
});

router.post('/download-zip', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const schema = z.object({
      fileIds: z.array(z.string().uuid()).min(1).max(200),
      name: z.string().trim().max(120).optional(),
    });
    const { fileIds, name } = schema.parse(req.body);

    const files = await prisma.file.findMany({
      where: { id: { in: fileIds }, userId, deletedAt: null },
      include: {
        storageObject: { include: { storageChannel: true } },
      },
    });

    const entries = files.map((f) => ({
      archivePath: sanitizeFilename(f.customName),
      fileId: f.id,
      providerType: f.storageObject.providerType,
      externalChannelId: f.storageObject.externalChannelId,
      channelAccessHash: f.storageObject.storageChannel?.accessHash || null,
      externalMessageId: f.storageObject.externalMessageId,
    }));

    await streamEntriesAsZip(res, userId, name || 'telecloud-seleccion', entries);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const file = await prisma.file.findFirst({
      where: { id: req.params.id, userId },
      include: {
        storageObject: true,
        favorites: { where: { userId }, select: { id: true } },
        fileTags: { include: { tag: true } },
      },
    });
    if (!file) {
      throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');
    }
    res.json({ file: serializeFile(file) });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const data = updateFileSchema.parse(req.body);

    const file = await prisma.file.findFirst({ where: { id: req.params.id, userId } });
    if (!file) {
      throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');
    }

    if (data.folderId) {
      const folder = await prisma.folder.findFirst({
        where: { id: data.folderId, userId, deletedAt: null },
      });
      if (!folder) {
        throw new AppError('Carpeta de destino no encontrada.', 404, 'FOLDER_NOT_FOUND');
      }
    }

    const updated = await prisma.file.update({
      where: { id: file.id },
      data: {
        ...(data.customName !== undefined ? { customName: sanitizeFilename(data.customName) } : {}),
        ...(data.folderId !== undefined ? { folderId: data.folderId } : {}),
        ...(data.category !== undefined ? { category: data.category } : {}),
      },
      include: {
        storageObject: true,
        favorites: { where: { userId }, select: { id: true } },
        fileTags: { include: { tag: true } },
      },
    });

    res.json({ file: serializeFile(updated) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/copy', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = copyFileSchema.parse(req.body || {});
    const copied = await copyFileLogical(
      req.user!.userId,
      req.params.id,
      data.folderId ?? null,
      data.customName
    );
    res.status(201).json({ file: copied });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/favorite', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const fileId = req.params.id;
    const file = await prisma.file.findFirst({ where: { id: fileId, userId } });
    if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');

    const existing = await prisma.favorite.findUnique({
      where: { userId_fileId: { userId, fileId } },
    });

    if (existing) {
      await prisma.favorite.delete({ where: { id: existing.id } });
      res.json({ isFavorite: false });
    } else {
      await prisma.favorite.create({ data: { userId, fileId } });
      res.json({ isFavorite: true });
    }
  } catch (err) {
    next(err);
  }
});

router.post('/:id/tags', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const fileId = req.params.id;
    const schema = z.object({
      tagId: z.string().uuid().optional(),
      name: z.string().trim().min(1).max(64).optional(),
      color: z.string().trim().max(32).optional(),
    });
    const data = schema.parse(req.body);

    const file = await prisma.file.findFirst({ where: { id: fileId, userId } });
    if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');

    let tagId = data.tagId;
    if (!tagId && data.name) {
      const tag = await prisma.tag.upsert({
        where: { userId_name: { userId, name: data.name } },
        update: {},
        create: { userId, name: data.name, color: data.color || '#0284c7' },
      });
      tagId = tag.id;
    }

    if (!tagId) {
      throw new AppError('Debe indicar tagId o name.', 400, 'TAG_REQUIRED');
    }

    await prisma.fileTag.upsert({
      where: { fileId_tagId: { fileId, tagId } },
      update: {},
      create: { fileId, tagId },
    });

    const updated = await prisma.file.findUnique({
      where: { id: fileId },
      include: {
        storageObject: true,
        favorites: { where: { userId }, select: { id: true } },
        fileTags: { include: { tag: true } },
      },
    });

    res.json({ file: serializeFile(updated!) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/tags/:tagId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const file = await prisma.file.findFirst({ where: { id: req.params.id, userId } });
    if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');

    await prisma.fileTag.deleteMany({
      where: { fileId: file.id, tagId: req.params.tagId },
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const file = await prisma.file.findFirst({ where: { id: req.params.id, userId } });
    if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');

    await prisma.file.update({
      where: { id: file.id },
      data: { deletedAt: new Date() },
    });

    await logActivity({
      userId,
      action: 'file.trash',
      resourceType: 'file',
      resourceId: file.id,
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/restore', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const file = await prisma.file.findFirst({ where: { id: req.params.id, userId } });
    if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');

    await prisma.file.update({
      where: { id: file.id },
      data: { deletedAt: null },
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/permanent', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const confirm = req.body?.confirm === true || req.query.confirm === 'true';
    if (!confirm) {
      throw new AppError(
        'Se requiere confirmación explícita para eliminar definitivamente el archivo.',
        400,
        'CONFIRMATION_REQUIRED'
      );
    }

    await permanentlyDeleteFile(req.user!.userId, req.params.id, req.ip);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/**
 * Pre-warms the local LRU media buffer for upcoming audio tracks or adjacent photos.
 */
router.post('/:id/prefetch', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const file = await prisma.file.findFirst({
      where: { id: req.params.id, userId, deletedAt: null },
      include: {
        storageObject: { include: { storageChannel: true } },
      },
    });
    if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');

    const size = Number(file.sizeBytes);
    if (isEligibleForMediaBuffer(file.category, size, file.storageObject.providerType)) {
      void ensureBufferedMediaPath({
        storageObjectId: file.storageObject.id,
        userId,
        providerType: file.storageObject.providerType,
        externalChannelId: file.storageObject.externalChannelId,
        channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
        externalMessageId: file.storageObject.externalMessageId,
      });
    }

    res.json({ ok: true, queued: true });
  } catch (err) {
    next(err);
  }
});

/**
 * Streaming endpoint with full HTTP Range Requests support (206 Partial Content).
 * Uses bounded local LRU disk buffer for Telegram audio & photos so seeking and previews are instant.
 */
router.get('/:id/stream', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const file = await prisma.file.findFirst({
      where: { id: req.params.id, userId },
      include: {
        storageObject: {
          include: { storageChannel: true },
        },
      },
    });
    if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');

    let totalSize = Number(file.sizeBytes);
    const rangeHeader = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', buildContentDisposition(file.customName, true));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (file.category === 'photo' || file.category === 'audio') {
      res.setHeader('Cache-Control', 'private, max-age=3600');
    }

    // Fast path: bounded local disk buffer for Telegram audio & photos (instant seek & replay)
    if (isEligibleForMediaBuffer(file.category, totalSize, file.storageObject.providerType)) {
      const bufferedPath = await ensureBufferedMediaPath({
        storageObjectId: file.storageObject.id,
        userId,
        providerType: file.storageObject.providerType,
        externalChannelId: file.storageObject.externalChannelId,
        channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
        externalMessageId: file.storageObject.externalMessageId,
      });

      if (bufferedPath && fs.existsSync(bufferedPath)) {
        const stat = fs.statSync(bufferedPath);
        totalSize = stat.size;

        if (rangeHeader && totalSize > 0) {
          const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
          if (!match) {
            res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
            return;
          }
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
          if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
            res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
            return;
          }

          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
          res.setHeader('Content-Length', String(end - start + 1));
          const diskStream = fs.createReadStream(bufferedPath, { start, end });
          diskStream.on('error', (err) => (!res.headersSent ? next(err) : res.end()));
          diskStream.pipe(res);
          return;
        }

        res.status(200);
        res.setHeader('Content-Length', String(totalSize));
        const diskStream = fs.createReadStream(bufferedPath);
        diskStream.on('error', (err) => (!res.headersSent ? next(err) : res.end()));
        diskStream.pipe(res);
        return;
      }
    }

    const provider = storageManager.getProviderByType(file.storageObject.providerType);

    if (rangeHeader && totalSize > 0) {
      const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }

      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : Math.min(start + 2 * 1024 * 1024 - 1, totalSize - 1);

      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }

      const chunkSize = end - start + 1;
      const { stream } = await provider.createReadStream({
        userId,
        externalChannelId: file.storageObject.externalChannelId,
        channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
        externalMessageId: file.storageObject.externalMessageId,
        start,
        end,
      });

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(chunkSize));

      stream.on('error', (err) => {
        if (!res.headersSent) next(err);
        else res.end();
      });
      stream.pipe(res);
      return;
    }

    const { stream, totalSize: providerTotalSize } = await provider.createReadStream({
      userId,
      externalChannelId: file.storageObject.externalChannelId,
      channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
      externalMessageId: file.storageObject.externalMessageId,
    });

    const finalSize = providerTotalSize || totalSize;
    res.status(200);
    if (finalSize > 0) {
      res.setHeader('Content-Length', String(finalSize));
    }
    stream.on('error', (err) => {
      if (!res.headersSent) next(err);
      else res.end();
    });
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/download', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const file = await prisma.file.findFirst({
      where: { id: req.params.id, userId },
      include: {
        storageObject: {
          include: { storageChannel: true },
        },
      },
    });
    if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');

    const provider = storageManager.getProviderByType(file.storageObject.providerType);
    const { stream } = await provider.createReadStream({
      userId,
      externalChannelId: file.storageObject.externalChannelId,
      channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
      externalMessageId: file.storageObject.externalMessageId,
    });

    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', String(Number(file.sizeBytes)));
    res.setHeader('Content-Disposition', buildContentDisposition(file.customName, false));
    res.setHeader('X-Content-Type-Options', 'nosniff');

    stream.on('error', (err) => {
      if (!res.headersSent) next(err);
      else res.end();
    });
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/thumbnail',
  thumbUpload.single('thumbnail'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.userId;
      const file = await prisma.file.findFirst({ where: { id: req.params.id, userId } });
      if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');

      if (!req.file?.buffer) {
        throw new AppError('No se recibió ninguna imagen de miniatura.', 400, 'NO_THUMBNAIL');
      }

      const thumbFileName = await saveThumbnailFromBuffer(req.file.buffer);
      if (file.thumbnailPath) {
        const oldFull = path.join(env.thumbnailDir, path.basename(file.thumbnailPath));
        await safeUnlink(oldFull);
      }

      await prisma.file.update({
        where: { id: file.id },
        data: { thumbnailPath: thumbFileName },
      });

      res.status(201).json({ hasThumbnail: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/:id/thumbnail', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const file = await prisma.file.findFirst({
      where: { id: req.params.id, userId },
      include: {
        storageObject: { include: { storageChannel: true } },
      },
    });

    if (!file) {
      throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');
    }

    if (file.thumbnailPath) {
      const fullPath = path.join(env.thumbnailDir, path.basename(file.thumbnailPath));
      if (fs.existsSync(fullPath)) {
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        fs.createReadStream(fullPath).pipe(res);
        return;
      }
    }

    // Auto-regenerate cached WebP thumbnail on the fly for photos (recovers cleanly after Render ephemeral disk restarts)
    if (file.category === 'photo' && Number(file.sizeBytes) <= 25 * 1024 * 1024) {
      const provider = storageManager.getProviderByType(file.storageObject.providerType);
      const { stream } = await provider.createReadStream({
        userId,
        externalChannelId: file.storageObject.externalChannelId,
        channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
        externalMessageId: file.storageObject.externalMessageId,
      });

      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const rawBuffer = Buffer.concat(chunks);
      if (rawBuffer.length > 0) {
        const thumbFileName = await saveThumbnailFromBuffer(rawBuffer);
        await prisma.file.update({
          where: { id: file.id },
          data: { thumbnailPath: thumbFileName },
        });
        const fullPath = path.join(env.thumbnailDir, thumbFileName);
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        fs.createReadStream(fullPath).pipe(res);
        return;
      }
    }

    throw new AppError('Miniatura no disponible.', 404, 'THUMBNAIL_NOT_FOUND');
  } catch (err) {
    next(err);
  }
});

router.get('/:id/preview-text', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const file = await prisma.file.findFirst({
      where: { id: req.params.id, userId },
      include: {
        storageObject: { include: { storageChannel: true } },
      },
    });

    if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');

    const maxBytes = 256 * 1024;
    const totalSize = Number(file.sizeBytes);
    const readEnd = Math.min(totalSize - 1, maxBytes - 1);

    const provider = storageManager.getProviderByType(file.storageObject.providerType);
    const { stream } = await provider.createReadStream({
      userId,
      externalChannelId: file.storageObject.externalChannelId,
      channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
      externalMessageId: file.storageObject.externalMessageId,
      start: 0,
      end: Math.max(0, readEnd),
    });

    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    res.json({
      content: Buffer.concat(chunks).toString('utf8'),
      truncated: totalSize > maxBytes,
      totalBytes: totalSize,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
