import crypto from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { requireAuth, requireCsrf } from '../middleware/auth';
import { AppError } from '../utils/errors';
import { logActivity } from '../services/activityService';

const router = Router();
router.use(requireAuth, requireCsrf);

const createShareSchema = z.object({
  resourceType: z.enum(['file', 'folder']),
  fileId: z.string().uuid().optional(),
  folderId: z.string().uuid().optional(),
  title: z.string().trim().max(255).optional().nullable(),
  securityCode: z
    .string()
    .trim()
    .min(4, 'El código de seguridad debe tener al menos 4 caracteres.')
    .max(64)
    .optional()
    .nullable()
    .or(z.literal('')),
  allowDownload: z.boolean().optional().default(true),
  expiresInHours: z.number().positive().max(24 * 365).optional().nullable(),
  maxAccessCount: z.number().int().min(1).max(100000).optional().nullable(),
});

const updateShareSchema = z.object({
  title: z.string().trim().max(255).optional().nullable(),
  securityCode: z.string().trim().max(64).optional().nullable(),
  removeSecurityCode: z.boolean().optional(),
  allowDownload: z.boolean().optional(),
  expiresInHours: z.number().positive().max(24 * 365).optional().nullable(),
  clearExpiration: z.boolean().optional(),
  maxAccessCount: z.number().int().min(1).max(100000).optional().nullable(),
  revoked: z.boolean().optional(),
});

function serializeOwnerShare(link: {
  id: string;
  token: string;
  resourceType: string;
  fileId: string | null;
  folderId: string | null;
  title: string | null;
  passwordHash: string | null;
  allowDownload: boolean;
  expiresAt: Date | null;
  maxAccessCount: number | null;
  accessCount: number;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  file?: { id: string; customName: string; category: string; sizeBytes: bigint; deletedAt: Date | null } | null;
  folder?: { id: string; name: string; deletedAt: Date | null } | null;
}) {
  const now = new Date();
  const isExpired = Boolean(link.expiresAt && link.expiresAt <= now);
  const isLimitReached = Boolean(link.maxAccessCount !== null && link.accessCount >= link.maxAccessCount);
  const isRevoked = Boolean(link.revokedAt);
  const status = isRevoked ? 'revoked' : isExpired ? 'expired' : isLimitReached ? 'limit_reached' : 'active';

  return {
    id: link.id,
    token: link.token,
    resourceType: link.resourceType,
    fileId: link.fileId,
    folderId: link.folderId,
    resourceName:
      link.resourceType === 'file'
        ? link.file?.customName || link.title || 'Archivo'
        : link.folder?.name || link.title || 'Carpeta',
    resourceCategory: link.file?.category || (link.resourceType === 'folder' ? 'folder' : 'other'),
    resourceSizeBytes: link.file ? Number(link.file.sizeBytes) : null,
    title: link.title,
    hasSecurityCode: Boolean(link.passwordHash),
    allowDownload: link.allowDownload,
    expiresAt: link.expiresAt ? link.expiresAt.toISOString() : null,
    maxAccessCount: link.maxAccessCount,
    accessCount: link.accessCount,
    revokedAt: link.revokedAt ? link.revokedAt.toISOString() : null,
    status,
    createdAt: link.createdAt.toISOString(),
    updatedAt: link.updatedAt.toISOString(),
  };
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const fileId = req.query.fileId as string | undefined;
    const folderId = req.query.folderId as string | undefined;

    const links = await prisma.shareLink.findMany({
      where: {
        userId,
        ...(fileId ? { fileId } : {}),
        ...(folderId ? { folderId } : {}),
      },
      include: {
        file: { select: { id: true, customName: true, category: true, sizeBytes: true, deletedAt: true } },
        folder: { select: { id: true, name: true, deletedAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ shares: links.map(serializeOwnerShare) });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const data = createShareSchema.parse(req.body);

    let resourceTitle = data.title || null;

    if (data.resourceType === 'file') {
      if (!data.fileId) throw new AppError('Debe especificar fileId.', 400, 'FILE_ID_REQUIRED');
      const file = await prisma.file.findFirst({ where: { id: data.fileId, userId, deletedAt: null } });
      if (!file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');
      resourceTitle = resourceTitle || file.customName;
    } else {
      if (!data.folderId) throw new AppError('Debe especificar folderId.', 400, 'FOLDER_ID_REQUIRED');
      const folder = await prisma.folder.findFirst({ where: { id: data.folderId, userId, deletedAt: null } });
      if (!folder) throw new AppError('Carpeta no encontrada.', 404, 'FOLDER_NOT_FOUND');
      resourceTitle = resourceTitle || folder.name;
    }

    const token = crypto.randomBytes(24).toString('base64url');
    const cleanCode = data.securityCode?.trim();
    const passwordHash = cleanCode ? await bcrypt.hash(cleanCode, 10) : null;
    const expiresAt =
      data.expiresInHours && data.expiresInHours > 0
        ? new Date(Date.now() + data.expiresInHours * 60 * 60 * 1000)
        : null;

    const created = await prisma.shareLink.create({
      data: {
        userId,
        token,
        resourceType: data.resourceType,
        fileId: data.resourceType === 'file' ? data.fileId : null,
        folderId: data.resourceType === 'folder' ? data.folderId : null,
        title: resourceTitle,
        passwordHash,
        allowDownload: data.allowDownload ?? true,
        expiresAt,
        maxAccessCount: data.maxAccessCount ?? null,
      },
      include: {
        file: { select: { id: true, customName: true, category: true, sizeBytes: true, deletedAt: true } },
        folder: { select: { id: true, name: true, deletedAt: true } },
      },
    });

    await logActivity({
      userId,
      action: 'share.create',
      resourceType: data.resourceType,
      resourceId: data.fileId || data.folderId,
      severity: 'security',
      ipAddress: req.ip,
      metadata: {
        shareId: created.id,
        hasSecurityCode: Boolean(passwordHash),
        allowDownload: created.allowDownload,
        expiresAt: expiresAt?.toISOString() || null,
      },
    });

    res.status(201).json({ share: serializeOwnerShare(created) });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const data = updateShareSchema.parse(req.body);

    const existing = await prisma.shareLink.findFirst({ where: { id: req.params.id, userId } });
    if (!existing) throw new AppError('Enlace compartido no encontrado.', 404, 'SHARE_NOT_FOUND');

    let passwordHashUpdate: string | null | undefined = undefined;
    if (data.removeSecurityCode) {
      passwordHashUpdate = null;
    } else if (data.securityCode && data.securityCode.trim().length > 0) {
      if (data.securityCode.trim().length < 4) {
        throw new AppError('El código de seguridad debe tener al menos 4 caracteres.', 400, 'INVALID_CODE');
      }
      passwordHashUpdate = await bcrypt.hash(data.securityCode.trim(), 10);
    }

    let expiresAtUpdate: Date | null | undefined = undefined;
    if (data.clearExpiration) {
      expiresAtUpdate = null;
    } else if (data.expiresInHours && data.expiresInHours > 0) {
      expiresAtUpdate = new Date(Date.now() + data.expiresInHours * 60 * 60 * 1000);
    }

    const updated = await prisma.shareLink.update({
      where: { id: existing.id },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(passwordHashUpdate !== undefined ? { passwordHash: passwordHashUpdate } : {}),
        ...(data.allowDownload !== undefined ? { allowDownload: data.allowDownload } : {}),
        ...(expiresAtUpdate !== undefined ? { expiresAt: expiresAtUpdate } : {}),
        ...(data.maxAccessCount !== undefined ? { maxAccessCount: data.maxAccessCount } : {}),
        ...(data.revoked !== undefined ? { revokedAt: data.revoked ? new Date() : null } : {}),
      },
      include: {
        file: { select: { id: true, customName: true, category: true, sizeBytes: true, deletedAt: true } },
        folder: { select: { id: true, name: true, deletedAt: true } },
      },
    });

    await logActivity({
      userId,
      action: data.revoked ? 'share.revoke' : 'share.update',
      resourceType: 'share_link',
      resourceId: updated.id,
      severity: 'security',
      ipAddress: req.ip,
    });

    res.json({ share: serializeOwnerShare(updated) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const existing = await prisma.shareLink.findFirst({ where: { id: req.params.id, userId } });
    if (!existing) throw new AppError('Enlace compartido no encontrado.', 404, 'SHARE_NOT_FOUND');

    await prisma.shareLink.delete({ where: { id: existing.id } });

    await logActivity({
      userId,
      action: 'share.delete',
      resourceType: 'share_link',
      resourceId: existing.id,
      severity: 'security',
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
