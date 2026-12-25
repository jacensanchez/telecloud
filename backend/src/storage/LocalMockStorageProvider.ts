import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { env } from '../config/env';
import {
  DeleteParams,
  RemoteFileDescriptor,
  StorageProvider,
  StreamParams,
  UploadParams,
  UploadResult,
} from './StorageProvider';
import { AppError } from '../utils/errors';

interface MockManifestEntry {
  externalMessageId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hash: string;
  uploadedAt: string;
  caption?: string;
}

/**
 * LocalMockStorageProvider:
 * Proveedor de almacenamiento simulado claramente identificado para desarrollo local y pruebas
 * cuando no se han configurado credenciales reales de Telegram (API_ID / API_HASH).
 * Nunca simula una conexión real con Telegram.
 */
export class LocalMockStorageProvider implements StorageProvider {
  public readonly providerType = 'mock' as const;
  public readonly isSimulated = true;

  private getChannelDir(channelExternalId: string): string {
    const safeId = channelExternalId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = path.join(env.mockStorageDir, safeId);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  private getManifestPath(channelExternalId: string): string {
    return path.join(this.getChannelDir(channelExternalId), '_manifest.json');
  }

  private readManifest(channelExternalId: string): Record<string, MockManifestEntry> {
    const manifestPath = this.getManifestPath(channelExternalId);
    if (!fs.existsSync(manifestPath)) {
      return {};
    }
    try {
      const raw = fs.readFileSync(manifestPath, 'utf8');
      return JSON.parse(raw) as Record<string, MockManifestEntry>;
    } catch {
      return {};
    }
  }

  private writeManifest(channelExternalId: string, manifest: Record<string, MockManifestEntry>): void {
    const manifestPath = this.getManifestPath(channelExternalId);
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  }

  private getBlobPath(channelExternalId: string, externalMessageId: string): string {
    const safeMsg = externalMessageId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.getChannelDir(channelExternalId), `${safeMsg}.blob`);
  }

  async uploadFile(params: UploadParams): Promise<UploadResult> {
    const manifest = this.readManifest(params.channelExternalId);
    const nextId = String(
      Object.keys(manifest).reduce((max, key) => {
        const n = Number(key);
        return Number.isFinite(n) && n > max ? n : max;
      }, 0) + 1
    );

    const destPath = this.getBlobPath(params.channelExternalId, nextId);

    await new Promise<void>((resolve, reject) => {
      const readStream = fs.createReadStream(params.filePath);
      const writeStream = fs.createWriteStream(destPath);
      let uploaded = 0;

      readStream.on('data', (chunk) => {
        uploaded += chunk.length;
        params.onProgress?.(uploaded, params.sizeBytes);
      });

      readStream.on('error', reject);
      writeStream.on('error', reject);
      writeStream.on('finish', resolve);
      readStream.pipe(writeStream);
    });

    manifest[nextId] = {
      externalMessageId: nextId,
      fileName: params.fileName,
      mimeType: params.mimeType,
      sizeBytes: params.sizeBytes,
      sha256Hash: params.sha256Hash,
      uploadedAt: new Date().toISOString(),
      caption: params.caption,
    };
    this.writeManifest(params.channelExternalId, manifest);

    return {
      providerType: 'mock',
      externalChannelId: params.channelExternalId,
      externalMessageId: nextId,
      externalFileId: `mock_${params.channelExternalId}_${nextId}`,
      sizeBytes: params.sizeBytes,
    };
  }

  async createReadStream(params: StreamParams): Promise<{ stream: Readable; totalSize?: number }> {
    const blobPath = this.getBlobPath(params.externalChannelId, params.externalMessageId);
    if (!fs.existsSync(blobPath)) {
      throw new AppError(
        'El objeto físico no fue encontrado en el almacenamiento local simulado.',
        404,
        'STORAGE_OBJECT_MISSING'
      );
    }

    const stat = fs.statSync(blobPath);
    const start = params.start ?? 0;
    const end = params.end !== undefined ? Math.min(params.end, stat.size - 1) : stat.size - 1;

    if (stat.size === 0) {
      return { stream: Readable.from([]), totalSize: 0 };
    }

    const stream = fs.createReadStream(blobPath, { start, end });
    return { stream, totalSize: stat.size };
  }

  async deleteFile(params: DeleteParams): Promise<void> {
    const blobPath = this.getBlobPath(params.externalChannelId, params.externalMessageId);
    if (fs.existsSync(blobPath)) {
      fs.unlinkSync(blobPath);
    }
    const manifest = this.readManifest(params.externalChannelId);
    if (manifest[params.externalMessageId]) {
      delete manifest[params.externalMessageId];
      this.writeManifest(params.externalChannelId, manifest);
    }
  }

  async listChannelFiles(
    _userId: string,
    channelExternalId: string,
    _channelAccessHash?: string | null,
    limit = 500
  ): Promise<RemoteFileDescriptor[]> {
    const manifest = this.readManifest(channelExternalId);
    const items: RemoteFileDescriptor[] = [];

    for (const entry of Object.values(manifest)) {
      const blobPath = this.getBlobPath(channelExternalId, entry.externalMessageId);
      if (!fs.existsSync(blobPath)) {
        continue;
      }
      items.push({
        externalChannelId: channelExternalId,
        externalMessageId: entry.externalMessageId,
        externalFileId: `mock_${channelExternalId}_${entry.externalMessageId}`,
        fileName: entry.fileName,
        mimeType: entry.mimeType,
        sizeBytes: entry.sizeBytes,
        uploadedAt: new Date(entry.uploadedAt),
        caption: entry.caption,
      });
      if (items.length >= limit) break;
    }

    return items;
  }

  async checkObjectExists(params: DeleteParams): Promise<boolean> {
    const blobPath = this.getBlobPath(params.externalChannelId, params.externalMessageId);
    return fs.existsSync(blobPath);
  }
}
