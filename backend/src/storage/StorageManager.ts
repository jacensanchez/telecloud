import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/errors';
import { LocalMockStorageProvider } from './LocalMockStorageProvider';
import { StorageProvider, StorageProviderType } from './StorageProvider';
import { TelegramStorageProvider } from './TelegramStorageProvider';

export interface ActiveStorageContext {
  provider: StorageProvider;
  channelId: string;
  externalChannelId: string;
  accessHash: string | null;
  channelTitle: string;
  maxFileSizeBytes: number;
}

class StorageManager {
  public readonly mockProvider = new LocalMockStorageProvider();
  public readonly telegramProvider = new TelegramStorageProvider();

  getProviderByType(type: StorageProviderType | string): StorageProvider {
    if (type === 'telegram') {
      return this.telegramProvider;
    }
    return this.mockProvider;
  }

  /**
   * Resuelve el proveedor de almacenamiento activo para un usuario.
   * - Si tiene cuenta Telegram vinculada + canal configurado + credenciales válidas -> TelegramStorageProvider.
   * - En caso contrario (sin credenciales o sin vincular) -> LocalMockStorageProvider claramente identificado.
   */
  async resolveActiveStorage(userId: string): Promise<ActiveStorageContext> {
    const account = await prisma.telegramAccount.findUnique({ where: { userId } });

    if (account && account.status === 'connected' && env.hasTelegramCredentials && env.storageMode !== 'mock') {
      const tgChannel = await prisma.storageChannel.findFirst({
        where: { userId, providerType: 'telegram' },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      });

      if (tgChannel) {
        return {
          provider: this.telegramProvider,
          channelId: tgChannel.id,
          externalChannelId: tgChannel.externalChannelId,
          accessHash: tgChannel.accessHash,
          channelTitle: tgChannel.title,
          maxFileSizeBytes: account.isPremium ? env.maxFileSizePremium : env.maxFileSizeStandard,
        };
      }
    }

    if (env.storageMode === 'telegram') {
      throw new AppError(
        'El modo STORAGE_MODE=telegram requiere vincular tu cuenta de Telegram y seleccionar un canal privado en Configuración.',
        400,
        'TELEGRAM_STORAGE_REQUIRED'
      );
    }

    // Ensure a clearly labeled simulated dev/test storage channel exists for the user
    const mockExternalId = `mock-channel-${userId.slice(0, 8)}`;
    const mockChannel = await prisma.storageChannel.upsert({
      where: {
        userId_providerType_externalChannelId: {
          userId,
          providerType: 'mock',
          externalChannelId: mockExternalId,
        },
      },
      update: {},
      create: {
        userId,
        providerType: 'mock',
        externalChannelId: mockExternalId,
        title: 'Almacenamiento Simulado Local (Desarrollo)',
        isDefault: true,
      },
    });

    return {
      provider: this.mockProvider,
      channelId: mockChannel.id,
      externalChannelId: mockChannel.externalChannelId,
      accessHash: null,
      channelTitle: mockChannel.title,
      maxFileSizeBytes: env.maxFileSizeStandard,
    };
  }
}

export const storageManager = new StorageManager();
