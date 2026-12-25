export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  avatarUrl?: string | null;
  createdAt?: string;
  settings?: UserSettings;
}

export interface UserSettings {
  id?: string;
  theme: 'light' | 'dark' | 'system';
  defaultView: 'grid' | 'list';
  language: 'es' | 'en';
  maxConcurrentTransfers: number;
  autoDeduplicate: boolean;
  compressPhotosOnUpload?: boolean;
  photoCompressionQuality?: number;
  cacheMaxMb: number;
}

export interface TagItem {
  id: string;
  name: string;
  color: string;
  fileCount?: number;
}

export interface FileItem {
  id: string;
  folderId: string | null;
  storageObjectId: string;
  originalName: string;
  customName: string;
  extension: string;
  mimeType: string;
  category: 'photo' | 'video' | 'document' | 'audio' | 'other';
  sizeBytes: number;
  sha256Hash: string;
  mediaWidth: number | null;
  mediaHeight: number | null;
  mediaDuration: number | null;
  capturedAt: string | null;
  exif: Record<string, unknown> | null;
  locationName: string | null;
  latitude: number | null;
  longitude: number | null;
  hasThumbnail: boolean;
  syncStatus: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isFavorite: boolean;
  tags: TagItem[];
  storage: {
    providerType: 'telegram' | 'mock' | string;
    externalChannelId: string;
    externalMessageId: string;
    refCount: number;
    isEncrypted: boolean;
  };
}

export interface FolderItem {
  id: string;
  parentId: string | null;
  name: string;
  color: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  fileCount?: number;
  subfolderCount?: number;
}

export interface BreadcrumbItem {
  id: string;
  name: string;
}

export interface AlbumSummary {
  id: string;
  name: string;
  description: string | null;
  coverFileId: string | null;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AlbumDetail {
  id: string;
  name: string;
  description: string | null;
  coverFileId: string | null;
  createdAt: string;
  updatedAt: string;
  files: FileItem[];
}

export interface TelegramStatus {
  credentialsConfigured: boolean;
  storageModeConfig: string;
  activeProvider: 'telegram' | 'mock';
  isSimulated: boolean;
  connected: boolean;
  account: {
    id: string;
    phoneMasked: string;
    username: string | null;
    firstName: string | null;
    lastName: string | null;
    isPremium: boolean;
    status: string;
    lastConnectedAt: string | null;
  } | null;
  activeChannel: {
    id: string;
    providerType: string;
    externalChannelId: string;
    title: string;
    isDefault: boolean;
    lastSyncedAt: string | null;
  } | null;
  channels: Array<{
    id: string;
    providerType: string;
    externalChannelId: string;
    title: string;
    isDefault: boolean;
    lastSyncedAt: string | null;
  }>;
  limits: {
    maxFileSizeBytes: number;
    standardLimitBytes: number;
    premiumLimitBytes: number;
  };
  securityNotice: string;
}

export interface DashboardData {
  stats: {
    totalFiles: number;
    photos: number;
    videos: number;
    documents: number;
    audio: number;
    other: number;
    folders: number;
    totalTrackedBytes: number;
    uniqueStorageObjects: number;
  };
  distribution: Array<{
    category: string;
    label: string;
    count: number;
    bytes: number;
  }>;
  recentFiles: FileItem[];
  telegram: {
    credentialsConfigured: boolean;
    connected: boolean;
    activeProvider: 'telegram' | 'mock';
    username: string | null;
    isPremium: boolean;
    lastConnectedAt: string | null;
    activeChannelTitle: string;
  };
  lastSync: {
    id: string;
    status: string;
    scannedCount: number;
    importedCount: number;
    missingRemoteCount: number;
    finishedAt: string | null;
    startedAt: string;
  } | null;
  activeTransfers: Array<{
    id: string;
    fileName: string;
    status: string;
    totalBytes: number;
    uploadedBytes: number;
    createdAt: string;
  }>;
}

export interface SyncJobItem {
  id: string;
  status: string;
  scannedCount: number;
  importedCount: number;
  missingRemoteCount: number;
  inconsistentCount: number;
  startedAt: string;
  finishedAt: string | null;
}

export interface ActivityEvent {
  id: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  severity: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ShareLinkItem {
  id: string;
  token: string;
  resourceType: 'file' | 'folder';
  fileId: string | null;
  folderId: string | null;
  resourceName: string;
  resourceCategory: string;
  resourceSizeBytes: number | null;
  title: string | null;
  hasSecurityCode: boolean;
  allowDownload: boolean;
  expiresAt: string | null;
  maxAccessCount: number | null;
  accessCount: number;
  revokedAt: string | null;
  status: 'active' | 'expired' | 'limit_reached' | 'revoked';
  createdAt: string;
  updatedAt: string;
}

export interface PublicSharedFile {
  id: string;
  customName: string;
  extension: string;
  mimeType: string;
  category: 'photo' | 'video' | 'document' | 'audio' | 'other';
  sizeBytes: number;
  mediaWidth: number | null;
  mediaHeight: number | null;
  hasThumbnail: boolean;
  createdAt: string;
}

export interface PublicSharePayload {
  locked: boolean;
  resourceType: 'file' | 'folder';
  title: string;
  allowDownload: boolean;
  expiresAt: string | null;
  maxAccessCount?: number | null;
  accessCount?: number;
  file?: PublicSharedFile;
  rootFolderId?: string;
  currentFolderId?: string;
  breadcrumbs?: Array<{ id: string; name: string }>;
  folders?: Array<{ id: string; name: string; fileCount: number; createdAt: string }>;
  files?: PublicSharedFile[];
}
