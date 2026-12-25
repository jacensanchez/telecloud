import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const dataDir = path.resolve(process.cwd(), process.env.DATA_DIR || './data');
const tempDir = path.resolve(process.cwd(), process.env.TEMP_DIR || path.join(dataDir, 'tmp'));
const thumbnailDir = path.resolve(process.cwd(), process.env.THUMBNAIL_DIR || path.join(dataDir, 'thumbnails'));
const mockStorageDir = path.resolve(process.cwd(), process.env.MOCK_STORAGE_DIR || path.join(dataDir, 'mock_storage'));

for (const dir of [dataDir, tempDir, thumbnailDir, mockStorageDir]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const rawApiId = process.env.TELEGRAM_API_ID?.trim();
const rawApiHash = process.env.TELEGRAM_API_HASH?.trim();
const parsedApiId = rawApiId ? Number(rawApiId) : null;

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test' || process.env.VITEST === 'true',
  port: Number(process.env.PORT || 4000),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  databaseProvider: (process.env.DATABASE_PROVIDER || 'mysql') as 'mysql' | 'sqlite',
  databaseUrl: process.env.DATABASE_URL || 'file:./dev.db',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET ||
    'telecloud_dev_access_secret_replace_in_production_32chars_min',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET ||
    'telecloud_dev_refresh_secret_replace_in_production_32chars_min',
  encryptionKey:
    process.env.ENCRYPTION_KEY ||
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  telegramApiId: parsedApiId && !Number.isNaN(parsedApiId) ? parsedApiId : null,
  telegramApiHash: rawApiHash || null,
  hasTelegramCredentials: Boolean(parsedApiId && !Number.isNaN(parsedApiId) && rawApiHash),
  storageMode: (process.env.STORAGE_MODE || 'auto') as 'auto' | 'telegram' | 'mock',
  dataDir,
  tempDir,
  thumbnailDir,
  mockStorageDir,
  maxFileSizeStandard: Number(process.env.MAX_FILE_SIZE_STANDARD || 2 * 1024 * 1024 * 1024),
  maxFileSizePremium: Number(process.env.MAX_FILE_SIZE_PREMIUM || 4 * 1024 * 1024 * 1024),
  maxConcurrentTransfers: Number(process.env.MAX_CONCURRENT_TRANSFERS || 3),
} as const;
