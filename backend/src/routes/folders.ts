import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { requireAuth, requireCsrf } from '../middleware/auth';
import { AppError } from '../utils/errors';
import { sanitizeFolderName } from '../utils/fileUtils';
import { getFolderBreadcrumbs } from '../services/fileService';
import { logActivity } from '../services/activityService';
import { collectFolderZipEntries, streamEntriesAsZip } from '../services/zipService';

const router = Router();
router.use(requireAuth, requireCsrf);

const createFolderSchema = z.object({
  name: z.string().trim().min(1, 'El nombre de la carpeta es requerido.').max(180),
  parentId: z.string().uuid().nullable().optional(),
  color: z.string().trim().max(32).nullable().optional(),
});

const updateFolderSchema = z.object({
  name: z.string().trim().min(1).max(180).optional(),
  parentId: z.string().uuid().nullable().optional(),
  color: z.string().trim().max(32).nullable().optional(),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const parentIdRaw = req.query.parentId as string | undefined;
    const all = req.query.all === 'true';
    const trash = req.query.trash === 'true';

    if (all) {
      const folders = await prisma.folder.findMany({
        where: { userId, deletedAt: null },
        orderBy: { name: 'asc' },
      });
      res.json({ folders });
      return;
    }

    const parentId = parentIdRaw && parentIdRaw !== 'root' ? parentIdRaw : null;

    const folders = await prisma.folder.findMany({
      where: {
        userId,
        ...(trash ? { deletedAt: { not: null } } : { parentId, deletedAt: null }),
      },
      include: {
        _count: {
          select: {
            files: { where: { deletedAt: null } },
            children: { where: { deletedAt: null } },
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    const breadcrumbs = trash ? [] : await getFolderBreadcrumbs(userId, parentId);

    res.json({
      folders: folders.map((f) => ({
        id: f.id,
        parentId: f.parentId,
        name: f.name,
        color: f.color,
        deletedAt: f.deletedAt ? f.deletedAt.toISOString() : null,
        createdAt: f.createdAt.toISOString(),
        updatedAt: f.updatedAt.toISOString(),
        fileCount: f._count.files,
        subfolderCount: f._count.children,
      })),
      breadcrumbs,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createFolderSchema.parse(req.body);
    const userId = req.user!.userId;
    const cleanName = sanitizeFolderName(data.name);
    if (!cleanName) {
      throw new AppError('Nombre de carpeta inválido.', 400, 'INVALID_FOLDER_NAME');
    }

    if (data.parentId) {
      const parent = await prisma.folder.findFirst({
        where: { id: data.parentId, userId, deletedAt: null },
      });
      if (!parent) {
        throw new AppError('La carpeta padre no existe.', 404, 'PARENT_NOT_FOUND');
      }
    }

    const duplicate = await prisma.folder.findFirst({
      where: {
        userId,
        parentId: data.parentId ?? null,
        name: cleanName,
        deletedAt: null,
      },
    });
    if (duplicate) {
      throw new AppError('Ya existe una carpeta con ese nombre en esta ubicación.', 409, 'FOLDER_EXISTS');
    }

    const folder = await prisma.folder.create({
      data: {
        userId,
        parentId: data.parentId ?? null,
        name: cleanName,
        color: data.color ?? null,
      },
    });

    await logActivity({
      userId,
      action: 'folder.create',
      resourceType: 'folder',
      resourceId: folder.id,
      ipAddress: req.ip,
      metadata: { name: folder.name },
    });

    res.status(201).json({ folder });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const folderId = req.params.id;
    const data = updateFolderSchema.parse(req.body);

    const folder = await prisma.folder.findFirst({ where: { id: folderId, userId } });
    if (!folder) {
      throw new AppError('Carpeta no encontrada.', 404, 'FOLDER_NOT_FOUND');
    }

    if (data.parentId !== undefined) {
      if (data.parentId === folderId) {
        throw new AppError('No puedes mover una carpeta dentro de sí misma.', 400, 'INVALID_MOVE');
      }
      if (data.parentId !== null) {
        // Verify target parent exists and is not a descendant
        const crumbs = await getFolderBreadcrumbs(userId, data.parentId);
        if (crumbs.length === 0) {
          throw new AppError('La carpeta de destino no existe.', 404, 'PARENT_NOT_FOUND');
        }
        if (crumbs.some((c) => c.id === folderId)) {
          throw new AppError('No puedes mover una carpeta dentro de una de sus subcarpetas.', 400, 'CYCLIC_MOVE');
        }
      }
    }

    const updated = await prisma.folder.update({
      where: { id: folderId },
      data: {
        ...(data.name !== undefined ? { name: sanitizeFolderName(data.name) } : {}),
        ...(data.parentId !== undefined ? { parentId: data.parentId } : {}),
        ...(data.color !== undefined ? { color: data.color } : {}),
      },
    });

    res.json({ folder: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const folderId = req.params.id;
    const permanent = req.query.permanent === 'true';
    const confirm = req.query.confirm === 'true' || req.body?.confirm === true;

    const folder = await prisma.folder.findFirst({ where: { id: folderId, userId } });
    if (!folder) {
      throw new AppError('Carpeta no encontrada.', 404, 'FOLDER_NOT_FOUND');
    }

    if (permanent) {
      if (!confirm) {
        throw new AppError('Se requiere confirmación para eliminar definitivamente la carpeta.', 400, 'CONFIRMATION_REQUIRED');
      }
      // Move any contained files to trash or root before deleting folder to prevent silent remote loss
      await prisma.file.updateMany({
        where: { folderId, userId },
        data: { folderId: null, deletedAt: new Date() },
      });
      await prisma.folder.delete({ where: { id: folderId } });
      res.json({ ok: true, permanent: true });
      return;
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.folder.update({ where: { id: folderId }, data: { deletedAt: now } }),
      prisma.file.updateMany({
        where: { folderId, userId, deletedAt: null },
        data: { deletedAt: now },
      }),
    ]);

    res.json({ ok: true, permanent: false });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/download-zip', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const folder = await prisma.folder.findFirst({
      where: { id: req.params.id, userId, deletedAt: null },
    });
    if (!folder) {
      throw new AppError('Carpeta no encontrada.', 404, 'FOLDER_NOT_FOUND');
    }
    const entries = await collectFolderZipEntries(userId, folder.id);
    await streamEntriesAsZip(res, userId, folder.name, entries);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/restore', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const folderId = req.params.id;

    const folder = await prisma.folder.findFirst({ where: { id: folderId, userId } });
    if (!folder) {
      throw new AppError('Carpeta no encontrada.', 404, 'FOLDER_NOT_FOUND');
    }

    await prisma.$transaction([
      prisma.folder.update({ where: { id: folderId }, data: { deletedAt: null } }),
      prisma.file.updateMany({
        where: { folderId, userId, deletedAt: { not: null } },
        data: { deletedAt: null },
      }),
    ]);

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
