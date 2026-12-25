import { Readable } from 'stream';
import bigInt from 'big-integer';
import { TelegramClient, Api } from 'teleproto';
import { StringSession } from 'teleproto/sessions';
import { computeCheck } from 'teleproto/Password';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { decryptSecret, encryptSecret } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import { withControlledRetry } from '../utils/retry';
import {
  DeleteParams,
  RemoteFileDescriptor,
  StorageProvider,
  StreamParams,
  UploadParams,
  UploadResult,
} from './StorageProvider';

interface PendingAuthState {
  client: TelegramClient;
  phoneNumber: string;
  phoneCodeHash: string;
  createdAt: number;
}

export interface TelegramChannelInfo {
  externalChannelId: string;
  accessHash: string;
  title: string;
  username?: string;
}

/**
 * TelegramStorageProvider:
 * Implementación real del protocolo MTProto de Telegram mediante `teleproto` (sucesor activo de GramJS).
 * - Preserva calidad original enviando siempre con `forceDocument: true`.
 * - Cifra las sesiones (StringSession) en BD con AES-256-GCM y nunca almacena códigos ni contraseñas 2FA.
 * - Soporta streaming por chunks (iterDownload con offset/limit) para HTTP Range Requests sin cargar en RAM.
 * - Respeta límites de velocidad y maneja FLOOD_WAIT con reintentos controlados.
 */
export class TelegramStorageProvider implements StorageProvider {
  public readonly providerType = 'telegram' as const;
  public readonly isSimulated = false;

  private pendingAuth = new Map<string, PendingAuthState>();
  private activeClients = new Map<string, TelegramClient>();

  private assertCredentials(): { apiId: number; apiHash: string } {
    if (!env.telegramApiId || !env.telegramApiHash) {
      throw new AppError(
        'No se han configurado TELEGRAM_API_ID y TELEGRAM_API_HASH en el servidor. Configúrelos en el archivo .env siguiendo el manual de Telegram.',
        503,
        'TELEGRAM_CREDENTIALS_MISSING'
      );
    }
    return { apiId: env.telegramApiId, apiHash: env.telegramApiHash };
  }

  private cleanupExpiredPendingAuth(): void {
    const now = Date.now();
    for (const [userId, state] of this.pendingAuth.entries()) {
      if (now - state.createdAt > 10 * 60 * 1000) {
        state.client.disconnect().catch(() => undefined);
        this.pendingAuth.delete(userId);
      }
    }
  }

  /**
   * Paso 1 de vinculación: envía código de verificación al número telefónico.
   */
  async startPhoneAuth(userId: string, phoneNumber: string): Promise<{ codeSent: boolean; phoneNumber: string }> {
    this.cleanupExpiredPendingAuth();
    const { apiId, apiHash } = this.assertCredentials();

    const existing = this.pendingAuth.get(userId);
    if (existing) {
      await existing.client.disconnect().catch(() => undefined);
      this.pendingAuth.delete(userId);
    }

    const client = new TelegramClient(new StringSession(''), apiId, apiHash, {
      connectionRetries: 5,
    });

    await client.connect();

    const sentCode = await withControlledRetry(
      () =>
        client.invoke(
          new Api.auth.SendCode({
            phoneNumber,
            apiId,
            apiHash,
            settings: new Api.CodeSettings({}),
          })
        ),
      { operationName: 'telegram.sendCode' }
    );

    const phoneCodeHash = (sentCode as { phoneCodeHash?: string }).phoneCodeHash;
    if (!phoneCodeHash) {
      await client.disconnect().catch(() => undefined);
      throw new AppError('Telegram no devolvió un phoneCodeHash válido.', 502, 'TELEGRAM_AUTH_ERROR');
    }

    this.pendingAuth.set(userId, {
      client,
      phoneNumber,
      phoneCodeHash,
      createdAt: Date.now(),
    });

    return { codeSent: true, phoneNumber };
  }

  /**
   * Paso 2 de vinculación: verifica el código recibido en Telegram.
   * Si la cuenta tiene 2FA activo, solicita la contraseña sin almacenarla.
   */
  async verifyPhoneCode(
    userId: string,
    code: string
  ): Promise<{ connected: boolean; requires2FA: boolean; passwordHint?: string }> {
    const pending = this.pendingAuth.get(userId);
    if (!pending) {
      throw new AppError(
        'No existe un proceso de vinculación activo o el código expiró. Solicita un nuevo código.',
        400,
        'TELEGRAM_AUTH_EXPIRED'
      );
    }

    try {
      await withControlledRetry(
        () =>
          pending.client.invoke(
            new Api.auth.SignIn({
              phoneNumber: pending.phoneNumber,
              phoneCodeHash: pending.phoneCodeHash,
              phoneCode: code.trim(),
            })
          ),
        { operationName: 'telegram.signIn', maxAttempts: 2 }
      );

      await this.persistAuthenticatedClient(userId, pending.client, pending.phoneNumber);
      this.pendingAuth.delete(userId);
      return { connected: true, requires2FA: false };
    } catch (err: unknown) {
      const msg = (err as { errorMessage?: string; message?: string })?.errorMessage || (err as Error)?.message || '';
      if (msg.includes('SESSION_PASSWORD_NEEDED')) {
        const pwdInfo = await pending.client.invoke(new Api.account.GetPassword());
        return {
          connected: false,
          requires2FA: true,
          passwordHint: pwdInfo.hint || undefined,
        };
      }
      if (msg.includes('PHONE_CODE_INVALID') || msg.includes('PHONE_CODE_EXPIRED')) {
        throw new AppError('El código de inicio de sesión es inválido o ha expirado.', 400, 'TELEGRAM_INVALID_CODE');
      }
      throw new AppError(`Error al verificar el código con Telegram: ${msg}`, 400, 'TELEGRAM_AUTH_FAILED');
    }
  }

  /**
   * Paso 3 (opcional): verificación de contraseña 2FA mediante protocolo SRP oficial.
   * La contraseña se utiliza exclusivamente en memoria para la prueba SRP y nunca se persiste ni se registra.
   */
  async verifyTwoFactorPassword(userId: string, password: string): Promise<{ connected: boolean }> {
    const pending = this.pendingAuth.get(userId);
    if (!pending) {
      throw new AppError(
        'La sesión de autenticación 2FA expiró. Inicia el proceso nuevamente.',
        400,
        'TELEGRAM_AUTH_EXPIRED'
      );
    }

    try {
      const passwordSrpResult = await pending.client.invoke(new Api.account.GetPassword());
      const passwordCheck = await computeCheck(passwordSrpResult, password);
      await pending.client.invoke(
        new Api.auth.CheckPassword({
          password: passwordCheck,
        })
      );

      await this.persistAuthenticatedClient(userId, pending.client, pending.phoneNumber);
      this.pendingAuth.delete(userId);
      return { connected: true };
    } catch (err: unknown) {
      const msg = (err as { errorMessage?: string; message?: string })?.errorMessage || (err as Error)?.message || '';
      if (msg.includes('PASSWORD_HASH_INVALID')) {
        throw new AppError('La contraseña de verificación en dos pasos (2FA) es incorrecta.', 400, 'TELEGRAM_INVALID_2FA');
      }
      throw new AppError(`Error al validar 2FA con Telegram: ${msg}`, 400, 'TELEGRAM_2FA_FAILED');
    }
  }

  private async persistAuthenticatedClient(
    userId: string,
    client: TelegramClient,
    phoneNumber: string
  ): Promise<void> {
    const me = (await client.getMe()) as Api.User;
    const rawSession = String(client.session.save() || '');
    const encryptedSession = encryptSecret(rawSession);

    await prisma.telegramAccount.upsert({
      where: { userId },
      update: {
        phoneNumber,
        telegramUserId: me?.id ? String(me.id) : null,
        username: me?.username || null,
        firstName: me?.firstName || null,
        lastName: me?.lastName || null,
        isPremium: Boolean(me?.premium),
        encryptedSession,
        status: 'connected',
        lastConnectedAt: new Date(),
      },
      create: {
        userId,
        phoneNumber,
        telegramUserId: me?.id ? String(me.id) : null,
        username: me?.username || null,
        firstName: me?.firstName || null,
        lastName: me?.lastName || null,
        isPremium: Boolean(me?.premium),
        encryptedSession,
        status: 'connected',
        lastConnectedAt: new Date(),
      },
    });

    this.activeClients.set(userId, client);
  }

  /**
   * Obtiene o reconecta el cliente MTProto del usuario a partir de la sesión cifrada en BD.
   */
  async getClientForUser(userId: string): Promise<TelegramClient> {
    const { apiId, apiHash } = this.assertCredentials();
    const cached = this.activeClients.get(userId);
    if (cached && cached.connected) {
      return cached;
    }

    const account = await prisma.telegramAccount.findUnique({ where: { userId } });
    if (!account || account.status !== 'connected') {
      throw new AppError('No hay una cuenta de Telegram vinculada y conectada.', 400, 'TELEGRAM_NOT_CONNECTED');
    }

    const rawSession = decryptSecret(account.encryptedSession);
    const client = new TelegramClient(new StringSession(rawSession), apiId, apiHash, {
      connectionRetries: 5,
    });
    await client.connect();

    const authorized = await client.isUserAuthorized();
    if (!authorized) {
      await prisma.telegramAccount.update({
        where: { userId },
        data: { status: 'disconnected' },
      });
      await client.disconnect().catch(() => undefined);
      throw new AppError(
        'La sesión de Telegram fue revocada o expiró. Vuelve a vincular tu cuenta.',
        401,
        'TELEGRAM_SESSION_REVOKED'
      );
    }

    this.activeClients.set(userId, client);
    return client;
  }

  async unlinkAccount(userId: string): Promise<void> {
    const pending = this.pendingAuth.get(userId);
    if (pending) {
      await pending.client.disconnect().catch(() => undefined);
      this.pendingAuth.delete(userId);
    }

    const active = this.activeClients.get(userId);
    if (active) {
      try {
        await active.invoke(new Api.auth.LogOut());
      } catch {
        // Ignore if session already logged out remotely
      }
      await active.disconnect().catch(() => undefined);
      this.activeClients.delete(userId);
    }

    await prisma.telegramAccount.deleteMany({ where: { userId } });
  }

  async listPrivateChannels(userId: string): Promise<TelegramChannelInfo[]> {
    const client = await this.getClientForUser(userId);
    const dialogs = await withControlledRetry(() => client.getDialogs({ limit: 150 }), {
      operationName: 'telegram.getDialogs',
    });

    const channels: TelegramChannelInfo[] = [
      {
        externalChannelId: 'me',
        accessHash: '',
        title: 'Mensajes guardados (Saved Messages)',
      },
    ];
    for (const dialog of dialogs) {
      const entity = dialog.entity;
      if (entity && entity instanceof Api.Channel && (entity.creator || entity.adminRights)) {
        channels.push({
          externalChannelId: String(entity.id),
          accessHash: String(entity.accessHash ?? ''),
          title: entity.title,
          username: entity.username || undefined,
        });
      }
    }
    return channels;
  }

  async createPrivateChannel(userId: string, title: string, about = 'Canal privado de almacenamiento TeleCloud'): Promise<TelegramChannelInfo> {
    const client = await this.getClientForUser(userId);
    const result = await withControlledRetry(
      () =>
        client.invoke(
          new Api.channels.CreateChannel({
            title,
            about,
            broadcast: true,
          })
        ),
      { operationName: 'telegram.createChannel' }
    );

    const chats = (result as { chats?: Api.TypeChat[] }).chats || [];
    const created = chats.find((c): c is Api.Channel => c instanceof Api.Channel);
    if (!created) {
      throw new AppError('No se pudo obtener la información del canal creado en Telegram.', 502, 'TELEGRAM_CHANNEL_ERROR');
    }

    return {
      externalChannelId: String(created.id),
      accessHash: String(created.accessHash ?? ''),
      title: created.title,
      username: created.username || undefined,
    };
  }

  private buildInputChannel(
    externalChannelId: string,
    accessHash?: string | null
  ): Api.InputPeerChannel | Api.InputPeerSelf {
    if (externalChannelId === 'me') {
      return new Api.InputPeerSelf();
    }
    return new Api.InputPeerChannel({
      channelId: bigInt(externalChannelId),
      accessHash: bigInt(accessHash || '0'),
    });
  }

  async uploadFile(params: UploadParams): Promise<UploadResult> {
    const client = await this.getClientForUser(params.userId);
    const peer = this.buildInputChannel(params.channelExternalId, params.channelAccessHash);

    const sent = await withControlledRetry(
      () =>
        client.sendFile(peer, {
          file: params.filePath,
          forceDocument: params.forceDocument ?? true,
          caption: params.caption || `TeleCloud | ${params.fileName} | sha256:${params.sha256Hash.slice(0, 16)}`,
          progressCallback: (progress: number) => {
            params.onProgress?.(Math.floor(progress * params.sizeBytes), params.sizeBytes);
          },
        }),
      { operationName: 'telegram.sendFile', maxAttempts: 3 }
    );

    const docId =
      sent.media && 'document' in sent.media && sent.media.document && 'id' in sent.media.document
        ? String(sent.media.document.id)
        : undefined;

    return {
      providerType: 'telegram',
      externalChannelId: params.channelExternalId,
      externalMessageId: String(sent.id),
      externalFileId: docId,
      sizeBytes: params.sizeBytes,
    };
  }

  async createReadStream(params: StreamParams): Promise<{ stream: Readable; totalSize?: number }> {
    const client = await this.getClientForUser(params.userId);
    const peer = this.buildInputChannel(params.externalChannelId, params.channelAccessHash);
    const msgId = Number(params.externalMessageId);

    const messages = await withControlledRetry(
      () => client.getMessages(peer, { ids: [msgId] }),
      { operationName: 'telegram.getMessageForDownload' }
    );

    const message = messages[0];
    if (!message || !message.media || message.media instanceof Api.MessageMediaEmpty) {
      throw new AppError(
        'El mensaje o archivo remoto no existe en el canal de Telegram.',
        404,
        'TELEGRAM_MESSAGE_NOT_FOUND'
      );
    }

    let totalSize: number | undefined;
    if ('document' in message.media && message.media.document && 'size' in message.media.document) {
      totalSize = Number(message.media.document.size);
    } else if (message.media instanceof Api.MessageMediaPhoto && message.media.photo instanceof Api.Photo) {
      // For regular Telegram Photo messages, download buffer once (photos are small, <5 MB) and slice for Range
      const downloaded = await withControlledRetry(
        () => client.downloadMedia(message, {}),
        { operationName: 'telegram.downloadPhoto' }
      );
      const buf = Buffer.isBuffer(downloaded)
        ? downloaded
        : typeof downloaded === 'string'
        ? Buffer.from(downloaded, 'binary')
        : Buffer.alloc(0);
      const start = params.start ?? 0;
      const end = params.end !== undefined ? Math.min(params.end, buf.length - 1) : buf.length - 1;
      const sliced = buf.length > 0 ? buf.subarray(start, end + 1) : buf;
      return { stream: Readable.from([sliced]), totalSize: buf.length };
    }

    const start = params.start ?? 0;
    const end = params.end ?? (totalSize !== undefined ? totalSize - 1 : undefined);
    const requestSize = 512 * 1024;
    // MTProto iterDownload requires offset aligned to 4096 bytes
    const alignedOffset = Math.floor(start / 4096) * 4096;
    const initialSkip = start - alignedOffset;
    const desiredBytes = end !== undefined ? Math.max(0, end - start + 1) : undefined;
    const abortController = new AbortController();

    const iterator = client.iterDownload(message, {
      offset: alignedOffset,
      limit: desiredBytes !== undefined ? desiredBytes + initialSkip : undefined,
      requestSize,
      signal: abortController.signal,
    });

    let skipped = 0;
    let emitted = 0;

    const stream = new Readable({
      async read() {
        try {
          const next = await iterator.next();
          if (next.done || !next.value) {
            this.push(null);
            return;
          }

          let chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value);

          if (skipped < initialSkip) {
            const needToSkip = initialSkip - skipped;
            if (chunk.length <= needToSkip) {
              skipped += chunk.length;
              return this._read(0);
            }
            chunk = chunk.subarray(needToSkip);
            skipped = initialSkip;
          }

          if (desiredBytes !== undefined) {
            const remaining = desiredBytes - emitted;
            if (remaining <= 0) {
              abortController.abort();
              this.push(null);
              return;
            }
            if (chunk.length > remaining) {
              chunk = chunk.subarray(0, remaining);
            }
          }

          emitted += chunk.length;
          this.push(chunk);

          if (desiredBytes !== undefined && emitted >= desiredBytes) {
            abortController.abort();
            this.push(null);
          }
        } catch (err) {
          if (abortController.signal.aborted) {
            this.push(null);
            return;
          }
          logger.error('Error streaming chunk from Telegram', { message: (err as Error).message });
          this.destroy(err as Error);
        }
      },
      destroy(err, cb) {
        abortController.abort();
        cb(err);
      },
    });

    return { stream, totalSize };
  }

  async deleteFile(params: DeleteParams): Promise<void> {
    const client = await this.getClientForUser(params.userId);
    const peer = this.buildInputChannel(params.externalChannelId, params.channelAccessHash);
    await withControlledRetry(
      () => client.deleteMessages(peer, [Number(params.externalMessageId)], { revoke: true }),
      { operationName: 'telegram.deleteMessages' }
    );
  }

  async listChannelFiles(
    userId: string,
    channelExternalId: string,
    channelAccessHash?: string | null,
    limit = 1000
  ): Promise<RemoteFileDescriptor[]> {
    const client = await this.getClientForUser(userId);
    const peer = this.buildInputChannel(channelExternalId, channelAccessHash);

    const mimeToExt = (mime: string): string => {
      const map: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
        'video/mp4': 'mp4',
        'video/webm': 'webm',
        'video/quicktime': 'mov',
        'audio/mpeg': 'mp3',
        'audio/ogg': 'ogg',
        'audio/wav': 'wav',
        'audio/mp4': 'm4a',
        'audio/flac': 'flac',
        'application/pdf': 'pdf',
      };
      return map[mime.toLowerCase()] || '';
    };

    const results: RemoteFileDescriptor[] = [];
    let offsetId = 0;
    const batchSize = 100;

    while (results.length < limit) {
      const remaining = Math.min(batchSize, limit - results.length);
      const messages = await withControlledRetry(
        () => client.getMessages(peer, { limit: remaining, offsetId }),
        { operationName: 'telegram.listChannelFiles' }
      );

      if (!messages || messages.length === 0) break;

      for (const msg of messages) {
        if (!msg.media) continue;

        if ('document' in msg.media && msg.media.document instanceof Api.Document) {
          const doc = msg.media.document;
          const mime = doc.mimeType || 'application/octet-stream';
          let fileName = '';
          let audioTitle = '';

          for (const attr of doc.attributes || []) {
            if (attr instanceof Api.DocumentAttributeFilename && attr.fileName) {
              fileName = attr.fileName;
              break;
            }
            if (attr instanceof Api.DocumentAttributeAudio) {
              const parts = [attr.performer, attr.title].filter(Boolean);
              if (parts.length > 0) audioTitle = parts.join(' - ');
            }
          }

          if (!fileName) {
            const ext = mimeToExt(mime);
            const base = audioTitle || `telegram_${msg.id}`;
            fileName = ext ? `${base}.${ext}` : base;
          }

          results.push({
            externalChannelId: channelExternalId,
            externalMessageId: String(msg.id),
            externalFileId: String(doc.id),
            fileName,
            mimeType: mime,
            sizeBytes: Number(doc.size || 0),
            uploadedAt: new Date((msg.date || Math.floor(Date.now() / 1000)) * 1000),
            caption: msg.message || undefined,
          });
        } else if (msg.media instanceof Api.MessageMediaPhoto && msg.media.photo instanceof Api.Photo) {
          const photo = msg.media.photo;
          let sizeBytes = 0;
          for (const s of photo.sizes || []) {
            if ('size' in s && typeof s.size === 'number' && s.size > sizeBytes) {
              sizeBytes = s.size;
            } else if ('sizes' in s && Array.isArray(s.sizes) && s.sizes.length > 0) {
              const maxProg = Math.max(...s.sizes.map(Number));
              if (maxProg > sizeBytes) sizeBytes = maxProg;
            }
          }

          const captionSnippet = msg.message?.trim().slice(0, 60).replace(/[^\w\s-]/g, '');
          const fileName = captionSnippet ? `${captionSnippet}_${msg.id}.jpg` : `foto_telegram_${msg.id}.jpg`;

          results.push({
            externalChannelId: channelExternalId,
            externalMessageId: String(msg.id),
            externalFileId: String(photo.id),
            fileName,
            mimeType: 'image/jpeg',
            sizeBytes,
            uploadedAt: new Date((msg.date || Math.floor(Date.now() / 1000)) * 1000),
            caption: msg.message || undefined,
          });
        }
      }

      const lastMsg = messages[messages.length - 1];
      if (!lastMsg || lastMsg.id === offsetId || messages.length < remaining) break;
      offsetId = lastMsg.id;
    }

    return results;
  }

  async checkObjectExists(params: DeleteParams): Promise<boolean> {
    try {
      const client = await this.getClientForUser(params.userId);
      const peer = this.buildInputChannel(params.externalChannelId, params.channelAccessHash);
      const messages = await client.getMessages(peer, { ids: [Number(params.externalMessageId)] });
      return Boolean(messages[0]?.media);
    } catch {
      return false;
    }
  }
}
