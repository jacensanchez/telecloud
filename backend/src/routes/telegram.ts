import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { requireAuth, requireCsrf } from '../middleware/auth';
import { storageManager } from '../storage/StorageManager';
import { AppError } from '../utils/errors';
import { logActivity } from '../services/activityService';
import { runChannelSync } from '../services/syncService';

const router = Router();
router.use(requireAuth, requireCsrf);

const startAuthSchema = z.object({
  phoneNumber: z
    .string()
    .trim()
    .regex(/^\+?[1-9]\d{6,15}$/, 'Ingresa un número telefónico válido en formato internacional (ej. +573001234567).'),
});

const verifyCodeSchema = z.object({
  code: z.string().trim().min(3, 'Ingresa el código recibido en Telegram.').max(16),
});

const verify2faSchema = z.object({
  password: z.string().min(1, 'Ingresa tu contraseña de verificación en dos pasos.'),
});

const createChannelSchema = z.object({
  title: z.string().trim().min(2, 'El nombre del canal debe tener al menos 2 caracteres.').max(120),
  about: z.string().trim().max(255).optional(),
});

const selectChannelSchema = z.object({
  externalChannelId: z.string().trim().min(1),
  accessHash: z.string().trim().optional().nullable(),
  title: z.string().trim().min(1).max(255),
});

router.get('/status', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId;
    const account = await prisma.telegramAccount.findUnique({
      where: { userId },
      select: {
        id: true,
        phoneNumber: true,
        telegramUserId: true,
        username: true,
        firstName: true,
        lastName: true,
        isPremium: true,
        status: true,
        lastConnectedAt: true,
      },
    });

    const channels = await prisma.storageChannel.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });

    const activeTelegramChannel = channels.find((c) => c.providerType === 'telegram' && c.isDefault)
      || channels.find((c) => c.providerType === 'telegram')
      || null;

    const isConnectedToTelegram = Boolean(
      account && account.status === 'connected' && env.hasTelegramCredentials
    );
    const activeProvider =
      isConnectedToTelegram && activeTelegramChannel && env.storageMode !== 'mock'
        ? 'telegram'
        : 'mock';

    res.json({
      credentialsConfigured: env.hasTelegramCredentials,
      storageModeConfig: env.storageMode,
      activeProvider,
      isSimulated: activeProvider === 'mock',
      connected: isConnectedToTelegram,
      account: account
        ? {
            ...account,
            // Mask middle digits of phone number for extra UI privacy
            phoneMasked:
              account.phoneNumber.length > 6
                ? `${account.phoneNumber.slice(0, 4)}****${account.phoneNumber.slice(-3)}`
                : account.phoneNumber,
          }
        : null,
      activeChannel: activeTelegramChannel || channels.find((c) => c.providerType === 'mock') || null,
      channels,
      limits: {
        maxFileSizeBytes: account?.isPremium ? env.maxFileSizePremium : env.maxFileSizeStandard,
        standardLimitBytes: env.maxFileSizeStandard,
        premiumLimitBytes: env.maxFileSizePremium,
      },
      securityNotice:
        'Los canales privados de Telegram utilizan cifrado cliente-servidor en la nube de Telegram, pero NO proporcionan cifrado de extremo a extremo (E2EE).',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/auth/start', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { phoneNumber } = startAuthSchema.parse(req.body);
    const result = await storageManager.telegramProvider.startPhoneAuth(req.user!.userId, phoneNumber);

    await logActivity({
      userId: req.user!.userId,
      action: 'telegram.auth_started',
      severity: 'security',
      ipAddress: req.ip,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/auth/verify', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { code } = verifyCodeSchema.parse(req.body);
    const result = await storageManager.telegramProvider.verifyPhoneCode(req.user!.userId, code);

    if (result.connected) {
      await logActivity({
        userId: req.user!.userId,
        action: 'telegram.connected',
        severity: 'security',
        ipAddress: req.ip,
      });
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/auth/2fa', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { password } = verify2faSchema.parse(req.body);
    const result = await storageManager.telegramProvider.verifyTwoFactorPassword(req.user!.userId, password);

    await logActivity({
      userId: req.user!.userId,
      action: 'telegram.connected_2fa',
      severity: 'security',
      ipAddress: req.ip,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/channels/remote', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const channels = await storageManager.telegramProvider.listPrivateChannels(req.user!.userId);
    res.json({ channels });
  } catch (err) {
    next(err);
  }
});

router.post('/channels/create', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { title, about } = createChannelSchema.parse(req.body);
    const userId = req.user!.userId;
    const account = await prisma.telegramAccount.findUnique({ where: { userId } });
    if (!account) {
      throw new AppError('Vincula primero una cuenta de Telegram.', 400, 'TELEGRAM_NOT_CONNECTED');
    }

    const created = await storageManager.telegramProvider.createPrivateChannel(userId, title, about);

    await prisma.storageChannel.updateMany({
      where: { userId, providerType: 'telegram' },
      data: { isDefault: false },
    });

    const channel = await prisma.storageChannel.create({
      data: {
        userId,
        telegramAccountId: account.id,
        providerType: 'telegram',
        externalChannelId: created.externalChannelId,
        accessHash: created.accessHash,
        title: created.title,
        isDefault: true,
      },
    });

    await logActivity({
      userId,
      action: 'telegram.channel_created',
      resourceType: 'storage_channel',
      resourceId: channel.id,
      ipAddress: req.ip,
      metadata: { title: channel.title },
    });

    res.status(201).json({ channel });
  } catch (err) {
    next(err);
  }
});

router.post('/channels/select', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = selectChannelSchema.parse(req.body);
    const userId = req.user!.userId;
    const account = await prisma.telegramAccount.findUnique({ where: { userId } });
    if (!account) {
      throw new AppError('Vincula primero una cuenta de Telegram.', 400, 'TELEGRAM_NOT_CONNECTED');
    }

    await prisma.storageChannel.updateMany({
      where: { userId, providerType: 'telegram' },
      data: { isDefault: false },
    });

    const channel = await prisma.storageChannel.upsert({
      where: {
        userId_providerType_externalChannelId: {
          userId,
          providerType: 'telegram',
          externalChannelId: data.externalChannelId,
        },
      },
      update: {
        title: data.title,
        accessHash: data.accessHash || null,
        isDefault: true,
      },
      create: {
        userId,
        telegramAccountId: account.id,
        providerType: 'telegram',
        externalChannelId: data.externalChannelId,
        accessHash: data.accessHash || null,
        title: data.title,
        isDefault: true,
      },
    });

    let syncJob = null;
    try {
      syncJob = await runChannelSync(userId, req.ip);
    } catch {
      // Allow channel selection to succeed even if immediate sync hits transient error
    }

    res.json({ channel, syncJob });
  } catch (err) {
    next(err);
  }
});

router.delete('/unlink', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const confirmed = req.body?.confirm === true || req.query.confirm === 'true';
    if (!confirmed) {
      throw new AppError('Se requiere confirmación explícita para desvincular la cuenta de Telegram.', 400, 'CONFIRMATION_REQUIRED');
    }

    await storageManager.telegramProvider.unlinkAccount(req.user!.userId);

    await logActivity({
      userId: req.user!.userId,
      action: 'telegram.unlinked',
      severity: 'security',
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
