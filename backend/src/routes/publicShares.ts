import fs from 'fs';
import path from 'path';
import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { shareUnlockRateLimiter } from '../middleware/rateLimit';
import { storageManager } from '../storage/StorageManager';
import { collectFolderZipEntries, streamEntriesAsZip } from '../services/zipService';
import { logActivity } from '../services/activityService';
import { sha256String } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { buildContentDisposition } from '../utils/fileUtils';

const router = Router();

function getUnlockCookieName(token: string): string {
  return `tc_share_${sha256String(token).slice(0, 16)}`;
}

function signShareUnlockToken(shareId: string, token: string): string {
  return jwt.sign({ shareId, token, purpose: 'share_unlock' }, env.jwtAccessSecret, {
    expiresIn: '2h',
  });
}

function isShareUnlocked(req: Request, shareId: string, token: string, hasPassword: boolean): boolean {
  if (!hasPassword) return true;
  const cookieVal = req.cookies?.[getUnlockCookieName(token)] as string | undefined;
  if (!cookieVal) return false;
  try {
    const decoded = jwt.verify(cookieVal, env.jwtAccessSecret) as {
      shareId?: string;
      token?: string;
      purpose?: string;
    };
    return decoded.purpose === 'share_unlock' && decoded.shareId === shareId && decoded.token === token;
  } catch {
    return false;
  }
}

async function resolveActiveShare(token: string) {
  const link = await prisma.shareLink.findUnique({
    where: { token },
    include: {
      file: {
        include: {
          storageObject: { include: { storageChannel: true } },
        },
      },
      folder: true,
    },
  });

  if (!link) {
    throw new AppError('Este enlace compartido no existe o fue eliminado.', 404, 'SHARE_NOT_FOUND');
  }
  if (link.revokedAt) {
    throw new AppError('El propietario revocó el acceso a este enlace.', 410, 'SHARE_REVOKED');
  }
  if (link.expiresAt && link.expiresAt <= new Date()) {
    throw new AppError('Este enlace compartido ha expirado.', 410, 'SHARE_EXPIRED');
  }
  if (link.maxAccessCount !== null && link.accessCount >= link.maxAccessCount) {
    throw new AppError('Este enlace alcanzó el límite máximo de aperturas permitidas.', 410, 'SHARE_LIMIT_REACHED');
  }

  if (link.resourceType === 'file' && (!link.file || link.file.deletedAt)) {
    throw new AppError('El archivo compartido ya no está disponible.', 404, 'SHARE_RESOURCE_DELETED');
  }
  if (link.resourceType === 'folder' && (!link.folder || link.folder.deletedAt)) {
    throw new AppError('La carpeta compartida ya no está disponible.', 404, 'SHARE_RESOURCE_DELETED');
  }

  return link;
}

/**
 * Verifies that `candidateFolderId` is equal to `rootFolderId` or a non-deleted descendant of it.
 * Prevents guests from escaping a shared folder subtree.
 */
async function verifyFolderInsideShareRoot(
  ownerUserId: string,
  rootFolderId: string,
  candidateFolderId: string
): Promise<Array<{ id: string; name: string }>> {
  const trail: Array<{ id: string; name: string }> = [];
  let currentId: string | null = candidateFolderId;
  let guard = 0;

  while (currentId && guard < 30) {
    const folder: { id: string; name: string; parentId: string | null } | null =
      await prisma.folder.findFirst({
        where: { id: currentId, userId: ownerUserId, deletedAt: null },
        select: { id: true, name: true, parentId: true },
      });
    if (!folder) {
      throw new AppError('Carpeta no encontrada dentro del enlace compartido.', 404, 'FOLDER_NOT_FOUND');
    }
    trail.unshift({ id: folder.id, name: folder.name });
    if (folder.id === rootFolderId) {
      return trail;
    }
    currentId = folder.parentId;
    guard += 1;
  }

  throw new AppError('Acceso denegado fuera de la carpeta compartida.', 403, 'SHARE_SCOPE_DENIED');
}

async function resolveFileWithinShare(
  link: Awaited<ReturnType<typeof resolveActiveShare>>,
  requestedFileId?: string
) {
  if (link.resourceType === 'file') {
    if (!link.file) throw new AppError('Archivo no encontrado.', 404, 'FILE_NOT_FOUND');
    return link.file;
  }

  if (!requestedFileId || !link.folderId) {
    throw new AppError('Debe especificar el archivo dentro de la carpeta compartida.', 400, 'FILE_ID_REQUIRED');
  }

  const file = await prisma.file.findFirst({
    where: { id: requestedFileId, userId: link.userId, deletedAt: null },
    include: { storageObject: { include: { storageChannel: true } } },
  });
  if (!file || !file.folderId) {
    throw new AppError('Archivo no encontrado dentro de la carpeta compartida.', 404, 'FILE_NOT_FOUND');
  }

  await verifyFolderInsideShareRoot(link.userId, link.folderId, file.folderId);
  return file;
}

function serializePublicFile(f: {
  id: string;
  customName: string;
  extension: string;
  mimeType: string;
  category: string;
  sizeBytes: bigint;
  mediaWidth: number | null;
  mediaHeight: number | null;
  thumbnailPath: string | null;
  createdAt: Date;
}) {
  return {
    id: f.id,
    customName: f.customName,
    extension: f.extension,
    mimeType: f.mimeType,
    category: f.category,
    sizeBytes: Number(f.sizeBytes),
    mediaWidth: f.mediaWidth,
    mediaHeight: f.mediaHeight,
    hasThumbnail: Boolean(f.thumbnailPath),
    createdAt: f.createdAt.toISOString(),
  };
}

/**
 * Unlock a security-code-protected share link.
 */
router.post('/:token/unlock', shareUnlockRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const schema = z.object({ code: z.string().trim().min(1, 'Ingresa el código de seguridad.') });
    const { code } = schema.parse(req.body);
    const link = await resolveActiveShare(req.params.token);

    if (!link.passwordHash) {
      res.json({ unlocked: true });
      return;
    }

    const valid = await bcrypt.compare(code, link.passwordHash);
    if (!valid) {
      await logActivity({
        userId: link.userId,
        action: 'share.unlock_failed',
        resourceType: 'share_link',
        resourceId: link.id,
        severity: 'security',
        ipAddress: req.ip,
      });
      throw new AppError('Código de seguridad incorrecto.', 401, 'INVALID_SECURITY_CODE');
    }

    const unlockJwt = signShareUnlockToken(link.id, link.token);
    res.cookie(getUnlockCookieName(link.token), unlockJwt, {
      httpOnly: true,
      secure: env.cookieSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: 2 * 60 * 60 * 1000,
    });

    await logActivity({
      userId: link.userId,
      action: 'share.unlocked',
      resourceType: 'share_link',
      resourceId: link.id,
      severity: 'info',
      ipAddress: req.ip,
    });

    res.json({ unlocked: true });
  } catch (err) {
    next(err);
  }
});

/**
 * Inspect shared file or browse shared folder.
 */
router.get('/:token', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const link = await resolveActiveShare(req.params.token);
    const unlocked = isShareUnlocked(req, link.id, link.token, Boolean(link.passwordHash));

    if (!unlocked) {
      res.json({
        locked: true,
        resourceType: link.resourceType,
        title: link.title || (link.resourceType === 'folder' ? 'Carpeta protegida' : 'Archivo protegido'),
        allowDownload: link.allowDownload,
        expiresAt: link.expiresAt ? link.expiresAt.toISOString() : null,
      });
      return;
    }

    const countView = req.query.countView !== 'false';
    if (countView) {
      await prisma.shareLink.update({
        where: { id: link.id },
        data: { accessCount: { increment: 1 } },
      });
    }

    if (link.resourceType === 'file' && link.file) {
      res.json({
        locked: false,
        resourceType: 'file',
        title: link.title || link.file.customName,
        allowDownload: link.allowDownload,
        expiresAt: link.expiresAt ? link.expiresAt.toISOString() : null,
        maxAccessCount: link.maxAccessCount,
        accessCount: link.accessCount + (countView ? 1 : 0),
        file: serializePublicFile(link.file),
      });
      return;
    }

    // Shared folder browsing strictly scoped to link.folderId subtree
    const requestedSubfolder = (req.query.folderId as string | undefined) || link.folderId!;
    const breadcrumbs = await verifyFolderInsideShareRoot(link.userId, link.folderId!, requestedSubfolder);

    const [subfolders, files] = await Promise.all([
      prisma.folder.findMany({
        where: { userId: link.userId, parentId: requestedSubfolder, deletedAt: null },
        include: {
          _count: { select: { files: { where: { deletedAt: null } } } },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.file.findMany({
        where: { userId: link.userId, folderId: requestedSubfolder, deletedAt: null },
        orderBy: { customName: 'asc' },
      }),
    ]);

    res.json({
      locked: false,
      resourceType: 'folder',
      title: link.title || link.folder?.name || 'Carpeta compartida',
      allowDownload: link.allowDownload,
      expiresAt: link.expiresAt ? link.expiresAt.toISOString() : null,
      maxAccessCount: link.maxAccessCount,
      accessCount: link.accessCount + (countView ? 1 : 0),
      rootFolderId: link.folderId,
      currentFolderId: requestedSubfolder,
      breadcrumbs,
      folders: subfolders.map((sf) => ({
        id: sf.id,
        name: sf.name,
        fileCount: sf._count.files,
        createdAt: sf.createdAt.toISOString(),
      })),
      files: files.map(serializePublicFile),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:token/stream', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const link = await resolveActiveShare(req.params.token);
    if (!isShareUnlocked(req, link.id, link.token, Boolean(link.passwordHash))) {
      throw new AppError('Se requiere código de seguridad para ver este contenido.', 401, 'SHARE_LOCKED');
    }

    const file = await resolveFileWithinShare(link, req.query.fileId as string | undefined);
    const totalSize = Number(file.sizeBytes);
    const provider = storageManager.getProviderByType(file.storageObject.providerType);
    const rangeHeader = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', buildContentDisposition(file.customName, true));
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (rangeHeader && totalSize > 0) {
      const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2]
        ? Math.min(Number(match[2]), totalSize - 1)
        : Math.min(start + 2 * 1024 * 1024 - 1, totalSize - 1);

      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }

      const { stream } = await provider.createReadStream({
        userId: link.userId,
        externalChannelId: file.storageObject.externalChannelId,
        channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
        externalMessageId: file.storageObject.externalMessageId,
        start,
        end,
      });

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      stream.on('error', (err) => (!res.headersSent ? next(err) : res.end()));
      stream.pipe(res);
      return;
    }

    const { stream, totalSize: providerTotalSize } = await provider.createReadStream({
      userId: link.userId,
      externalChannelId: file.storageObject.externalChannelId,
      channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
      externalMessageId: file.storageObject.externalMessageId,
    });

    const finalSize = providerTotalSize || totalSize;
    res.status(200);
    if (finalSize > 0) {
      res.setHeader('Content-Length', String(finalSize));
    }
    stream.on('error', (err) => (!res.headersSent ? next(err) : res.end()));
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

router.get('/:token/thumbnail', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const link = await resolveActiveShare(req.params.token);
    if (!isShareUnlocked(req, link.id, link.token, Boolean(link.passwordHash))) {
      throw new AppError('Se requiere código de seguridad.', 401, 'SHARE_LOCKED');
    }
    const file = await resolveFileWithinShare(link, req.query.fileId as string | undefined);
    if (!file.thumbnailPath) throw new AppError('Miniatura no disponible.', 404, 'THUMBNAIL_NOT_FOUND');

    const fullPath = path.join(env.thumbnailDir, path.basename(file.thumbnailPath));
    if (!fs.existsSync(fullPath)) throw new AppError('Miniatura no encontrada.', 404, 'THUMBNAIL_MISSING');

    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    next(err);
  }
});

router.get('/:token/preview-text', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const link = await resolveActiveShare(req.params.token);
    if (!isShareUnlocked(req, link.id, link.token, Boolean(link.passwordHash))) {
      throw new AppError('Se requiere código de seguridad.', 401, 'SHARE_LOCKED');
    }
    const file = await resolveFileWithinShare(link, req.query.fileId as string | undefined);
    const maxBytes = 256 * 1024;
    const totalSize = Number(file.sizeBytes);
    const readEnd = Math.min(totalSize - 1, maxBytes - 1);

    const provider = storageManager.getProviderByType(file.storageObject.providerType);
    const { stream } = await provider.createReadStream({
      userId: link.userId,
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

router.get('/:token/download', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const link = await resolveActiveShare(req.params.token);
    if (!isShareUnlocked(req, link.id, link.token, Boolean(link.passwordHash))) {
      throw new AppError('Se requiere código de seguridad.', 401, 'SHARE_LOCKED');
    }
    if (!link.allowDownload) {
      throw new AppError('El propietario deshabilitó la descarga para este enlace.', 403, 'DOWNLOAD_DISABLED');
    }

    const file = await resolveFileWithinShare(link, req.query.fileId as string | undefined);
    const provider = storageManager.getProviderByType(file.storageObject.providerType);
    const { stream } = await provider.createReadStream({
      userId: link.userId,
      externalChannelId: file.storageObject.externalChannelId,
      channelAccessHash: file.storageObject.storageChannel?.accessHash || null,
      externalMessageId: file.storageObject.externalMessageId,
    });

    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', String(Number(file.sizeBytes)));
    res.setHeader('Content-Disposition', buildContentDisposition(file.customName, false));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    stream.on('error', (err) => (!res.headersSent ? next(err) : res.end()));
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

router.get('/:token/download-zip', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const link = await resolveActiveShare(req.params.token);
    if (!isShareUnlocked(req, link.id, link.token, Boolean(link.passwordHash))) {
      throw new AppError('Se requiere código de seguridad.', 401, 'SHARE_LOCKED');
    }
    if (!link.allowDownload) {
      throw new AppError('El propietario deshabilitó la descarga para este enlace.', 403, 'DOWNLOAD_DISABLED');
    }
    if (link.resourceType !== 'folder' || !link.folderId) {
      throw new AppError('La descarga ZIP solo aplica a carpetas compartidas.', 400, 'NOT_A_FOLDER');
    }

    const requestedSubfolder = (req.query.folderId as string | undefined) || link.folderId;
    await verifyFolderInsideShareRoot(link.userId, link.folderId, requestedSubfolder);

    const entries = await collectFolderZipEntries(link.userId, requestedSubfolder);
    await streamEntriesAsZip(res, link.userId, link.title || link.folder?.name || 'carpeta-compartida', entries);
  } catch (err) {
    next(err);
  }
});

export default router;
