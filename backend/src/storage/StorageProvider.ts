import { Readable } from 'stream';

export type StorageProviderType = 'telegram' | 'mock';

export interface UploadParams {
  userId: string;
  channelExternalId: string;
  channelAccessHash?: string | null;
  filePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hash: string;
  forceDocument?: boolean;
  caption?: string;
  onProgress?: (uploadedBytes: number, totalBytes: number) => void;
}

export interface UploadResult {
  providerType: StorageProviderType;
  externalChannelId: string;
  externalMessageId: string;
  externalFileId?: string;
  sizeBytes: number;
}

export interface StreamParams {
  userId: string;
  externalChannelId: string;
  channelAccessHash?: string | null;
  externalMessageId: string;
  start?: number;
  end?: number;
}

export interface DeleteParams {
  userId: string;
  externalChannelId: string;
  channelAccessHash?: string | null;
  externalMessageId: string;
}

export interface RemoteFileDescriptor {
  externalChannelId: string;
  externalMessageId: string;
  externalFileId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: Date;
  caption?: string;
}

export interface StorageProvider {
  readonly providerType: StorageProviderType;
  readonly isSimulated: boolean;

  uploadFile(params: UploadParams): Promise<UploadResult>;
  createReadStream(params: StreamParams): Promise<{ stream: Readable; totalSize?: number }>;
  deleteFile(params: DeleteParams): Promise<void>;
  listChannelFiles(
    userId: string,
    channelExternalId: string,
    channelAccessHash?: string | null,
    limit?: number
  ): Promise<RemoteFileDescriptor[]>;
  checkObjectExists(params: DeleteParams): Promise<boolean>;
}
