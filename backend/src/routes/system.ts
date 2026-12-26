import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { requireAuth, requireCsrf } from '../middleware/auth';
import { serializeFile } from '../services/fileService';
import { clearTempCache, getCacheStats } from '../services/mediaService';
import { clearMediaBufferCache } from '../services/streamCacheService';
import { exportUserCatalog, restoreUserOrganization, runChannelSync } from '../services/syncService';

const router = Router();
router.use(requireAuth, requireCsrf);

const updateSettingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  defaultView: z.enum(['grid', 'list']).optional(),
  language: z.enum(['es', 'en']).optional(),
  maxConcurrentTransfers: z.number().int().min(1).max(8).optional(),
  autoDeduplicate: z.boolean().optional(),
  compressPhotosOnUpload: z.boolean().optional(),
  photoCompressionQuality: z.number().int().min(60).max(95).optional(),
  cacheMaxMb: z.number().int().min(64).max(10240).optional(),
});

router.get('/dashboard', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;

    const [
      activeFiles,
      folderCount,
      recentFiles,
      telegramAccount,
      activeChannels,
      lastSyncJob,
      activeTransfers,
    ] = await Promise.all([
      prisma.file.findMany({
        where: { userId, deletedAt: null },
        select: { category: true, sizeBytes: true, storageObjectId: true },
      }),
      prisma.folder.count({ where: { userId, deletedAt: null } }),
      prisma.file.findMany({
        where: { userId, deletedAt: null },
        include: {
          storageObject: true,
          favorites: { where: { userId }, select: { id: true } },
          fileTags: { include: { tag: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      prisma.telegramAccount.findUnique({
        where: { userId },
        select: { status: true, username: true, isPremium: true, lastConnectedAt: true },
      }),
      prisma.storageChannel.findMany({
        where: { userId },
        orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
      }),
      prisma.syncJob.findFirst({
        where: { userId },
        orderBy: { startedAt: 'desc' },
      }),
      prisma.uploadTask.findMany({
        where: { userId, status: { in: ['queued', 'uploading'] } },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const counts = {
      totalFiles: activeFiles.length,
      photos: 0,
      videos: 0,
      documents: 0,
      audio: 0,
      other: 0,
      folders: folderCount,
    };

    const bytesByCategory = {
      photo: 0,
      video: 0,
      document: 0,
      audio: 0,
      other: 0,
    };

    let totalTrackedBytes = 0;
    const uniqueObjects = new Set<string>();

    for (const f of activeFiles) {
      const sz = Number(f.sizeBytes);
      totalTrackedBytes += sz;
      uniqueObjects.add(f.storageObjectId);

      if (f.category === 'photo') {
        counts.photos += 1;
        bytesByCategory.photo += sz;
      } else if (f.category === 'video') {
        counts.videos += 1;
        bytesByCategory.video += sz;
      } else if (f.category === 'document') {
        counts.documents += 1;
        bytesByCategory.document += sz;
      } else if (f.category === 'audio') {
        counts.audio += 1;
        bytesByCategory.audio += sz;
      } else {
        counts.other += 1;
        bytesByCategory.other += sz;
      }
    }

    const isTelegramConnected = Boolean(
      telegramAccount && telegramAccount.status === 'connected' && env.hasTelegramCredentials
    );
    const activeTelegramChannel = activeChannels.find((c) => c.providerType === 'telegram');

    res.json({
      stats: {
        ...counts,
        totalTrackedBytes,
        uniqueStorageObjects: uniqueObjects.size,
      },
      distribution: [
        { category: 'photo', label: 'Fotografías', count: counts.photos, bytes: bytesByCategory.photo },
        { category: 'video', label: 'Videos', count: counts.videos, bytes: bytesByCategory.video },
        { category: 'document', label: 'Documentos', count: counts.documents, bytes: bytesByCategory.document },
        { category: 'audio', label: 'Audios', count: counts.audio, bytes: bytesByCategory.audio },
        { category: 'other', label: 'Otros', count: counts.other, bytes: bytesByCategory.other },
      ],
      recentFiles: recentFiles.map(serializeFile),
      telegram: {
        credentialsConfigured: env.hasTelegramCredentials,
        connected: isTelegramConnected,
        activeProvider: isTelegramConnected && activeTelegramChannel && env.storageMode !== 'mock' ? 'telegram' : 'mock',
        username: telegramAccount?.username || null,
        isPremium: telegramAccount?.isPremium || false,
        lastConnectedAt: telegramAccount?.lastConnectedAt?.toISOString() || null,
        activeChannelTitle: activeTelegramChannel?.title || 'Almacenamiento Simulado Local (Desarrollo)',
      },
      lastSync: lastSyncJob
        ? {
            id: lastSyncJob.id,
            status: lastSyncJob.status,
            scannedCount: lastSyncJob.scannedCount,
            importedCount: lastSyncJob.importedCount,
            missingRemoteCount: lastSyncJob.missingRemoteCount,
            finishedAt: lastSyncJob.finishedAt?.toISOString() || null,
            startedAt: lastSyncJob.startedAt.toISOString(),
          }
        : null,
      activeTransfers: activeTransfers.map((t) => ({
        id: t.id,
        fileName: t.fileName,
        status: t.status,
        totalBytes: Number(t.totalBytes),
        uploadedBytes: Number(t.uploadedBytes),
        createdAt: t.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/transfers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tasks = await prisma.uploadTask.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });

    res.json({
      transfers: tasks.map((t) => ({
        id: t.id,
        fileName: t.fileName,
        mimeType: t.mimeType,
        totalBytes: Number(t.totalBytes),
        uploadedBytes: Number(t.uploadedBytes),
        status: t.status,
        errorMessage: t.errorMessage,
        retryCount: t.retryCount,
        createdAt: t.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/activity', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const logs = await prisma.activityLog.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    res.json({
      events: logs.map((l) => ({
        id: l.id,
        action: l.action,
        resourceType: l.resourceType,
        resourceId: l.resourceId,
        severity: l.severity,
        metadata: l.metadataJson ? JSON.parse(l.metadataJson) : null,
        createdAt: l.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/sync/run', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const job = await runChannelSync(req.user!.userId, req.ip);
    res.json({ job });
  } catch (err) {
    next(err);
  }
});

router.get('/sync/jobs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const jobs = await prisma.syncJob.findMany({
      where: { userId: req.user!.userId },
      orderBy: { startedAt: 'desc' },
      take: 20,
    });
    res.json({ jobs });
  } catch (err) {
    next(err);
  }
});

router.get('/backup/catalog', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const catalog = await exportUserCatalog(req.user!.userId);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="telecloud-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(catalog, null, 2));
  } catch (err) {
    next(err);
  }
});

router.post('/backup/restore', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await restoreUserOrganization(req.user!.userId, req.body);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.get('/settings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const settings = await prisma.userSetting.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });
    const cache = getCacheStats();
    res.json({ settings, cache });
  } catch (err) {
    next(err);
  }
});

router.patch('/settings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = updateSettingsSchema.parse(req.body);
    const settings = await prisma.userSetting.upsert({
      where: { userId: req.user!.userId },
      update: data,
      create: { userId: req.user!.userId, ...data },
    });
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

router.delete('/settings/cache', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const cleared = clearTempCache();
    const clearedMedia = clearMediaBufferCache();
    const cache = getCacheStats();
    res.json({ ok: true, deletedFiles: cleared.deletedFiles + clearedMedia, cache });
  } catch (err) {
    next(err);
  }
});

export default router;
