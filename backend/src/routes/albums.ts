import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { requireAuth, requireCsrf } from '../middleware/auth';
import { AppError } from '../utils/errors';
import { serializeFile } from '../services/fileService';
import { streamEntriesAsZip } from '../services/zipService';
import { sanitizeFilename } from '../utils/fileUtils';

const router = Router();
router.use(requireAuth, requireCsrf);

const createAlbumSchema = z.object({
  name: z.string().trim().min(1, 'El nombre del álbum es obligatorio.').max(180),
  description: z.string().trim().max(1000).optional().nullable(),
});

const updateAlbumSchema = z.object({
  name: z.string().trim().min(1).max(180).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  coverFileId: z.string().uuid().optional().nullable(),
});

const addFilesSchema = z.object({
  fileIds: z.array(z.string().uuid()).min(1).max(200),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const albums = await prisma.album.findMany({
      where: { userId },
      include: {
        albumFiles: {
          where: { file: { deletedAt: null } },
          orderBy: { addedAt: 'desc' },
          take: 1,
          include: { file: { select: { id: true, thumbnailPath: true, category: true } } },
        },
        _count: {
          select: { albumFiles: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    res.json({
      albums: albums.map((a) => ({
        id: a.id,
        name: a.name,
        description: a.description,
        coverFileId: a.coverFileId || a.albumFiles[0]?.file.id || null,
        itemCount: a._count.albumFiles,
        createdAt: a.createdAt.toISOString(),
        updatedAt: a.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createAlbumSchema.parse(req.body);
    const album = await prisma.album.create({
      data: {
        userId: req.user!.userId,
        name: data.name,
        description: data.description || null,
      },
    });
    res.status(201).json({ album });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const album = await prisma.album.findFirst({
      where: { id: req.params.id, userId },
      include: {
        albumFiles: {
          where: { file: { deletedAt: null } },
          orderBy: [{ sortOrder: 'asc' }, { addedAt: 'desc' }],
          include: {
            file: {
              include: {
                storageObject: true,
                favorites: { where: { userId }, select: { id: true } },
                fileTags: { include: { tag: true } },
              },
            },
          },
        },
      },
    });

    if (!album) {
      throw new AppError('Álbum no encontrado.', 404, 'ALBUM_NOT_FOUND');
    }

    res.json({
      album: {
        id: album.id,
        name: album.name,
        description: album.description,
        coverFileId: album.coverFileId || album.albumFiles[0]?.file.id || null,
        createdAt: album.createdAt.toISOString(),
        updatedAt: album.updatedAt.toISOString(),
        files: album.albumFiles.map((af) => serializeFile(af.file)),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const data = updateAlbumSchema.parse(req.body);
    const existing = await prisma.album.findFirst({ where: { id: req.params.id, userId } });
    if (!existing) throw new AppError('Álbum no encontrado.', 404, 'ALBUM_NOT_FOUND');

    const updated = await prisma.album.update({
      where: { id: existing.id },
      data,
    });
    res.json({ album: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const existing = await prisma.album.findFirst({ where: { id: req.params.id, userId } });
    if (!existing) throw new AppError('Álbum no encontrado.', 404, 'ALBUM_NOT_FOUND');

    await prisma.album.delete({ where: { id: existing.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/files', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const { fileIds } = addFilesSchema.parse(req.body);

    const album = await prisma.album.findFirst({ where: { id: req.params.id, userId } });
    if (!album) throw new AppError('Álbum no encontrado.', 404, 'ALBUM_NOT_FOUND');

    let added = 0;
    for (const fileId of fileIds) {
      const file = await prisma.file.findFirst({ where: { id: fileId, userId, deletedAt: null } });
      if (!file) continue;
      await prisma.albumFile.upsert({
        where: { albumId_fileId: { albumId: album.id, fileId } },
        update: {},
        create: { albumId: album.id, fileId },
      });
      added += 1;
    }

    if (!album.coverFileId && fileIds[0]) {
      await prisma.album.update({ where: { id: album.id }, data: { coverFileId: fileIds[0] } });
    }

    res.json({ ok: true, added });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/download-zip', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const album = await prisma.album.findFirst({
      where: { id: req.params.id, userId },
      include: {
        albumFiles: {
          where: { file: { deletedAt: null } },
          include: {
            file: {
              include: {
                storageObject: { include: { storageChannel: true } },
              },
            },
          },
        },
      },
    });
    if (!album) throw new AppError('Álbum no encontrado.', 404, 'ALBUM_NOT_FOUND');

    const entries = album.albumFiles.map((af) => ({
      archivePath: sanitizeFilename(af.file.customName),
      fileId: af.file.id,
      providerType: af.file.storageObject.providerType,
      externalChannelId: af.file.storageObject.externalChannelId,
      channelAccessHash: af.file.storageObject.storageChannel?.accessHash || null,
      externalMessageId: af.file.storageObject.externalMessageId,
    }));

    await streamEntriesAsZip(res, userId, album.name, entries);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/files/:fileId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const album = await prisma.album.findFirst({ where: { id: req.params.id, userId } });
    if (!album) throw new AppError('Álbum no encontrado.', 404, 'ALBUM_NOT_FOUND');

    await prisma.albumFile.deleteMany({
      where: { albumId: album.id, fileId: req.params.fileId },
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
