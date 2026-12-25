import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { computeFileSha256, decryptSecret, encryptSecret } from '../src/utils/crypto';
import {
  buildContentDisposition,
  classifyFileCategory,
  extractExtension,
  sanitizeFilename,
} from '../src/utils/fileUtils';
import { extractFloodWaitSeconds, withControlledRetry } from '../src/utils/retry';
import { LocalMockStorageProvider } from '../src/storage/LocalMockStorageProvider';

describe('Crypto utilities', () => {
  it('encrypts and decrypts Telegram sessions with AES-256-GCM', () => {
    const sampleSession = '1BVtsOHwBu3sampleTelegramStringSessionData==';
    const encrypted = encryptSecret(sampleSession);
    expect(encrypted).not.toContain(sampleSession);
    expect(encrypted.split(':')).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(sampleSession);
  });

  it('rejects tampered ciphertext', () => {
    const encrypted = encryptSecret('secret-session-value');
    const parts = encrypted.split(':');
    parts[2] = Buffer.from('tampered').toString('base64');
    expect(() => decryptSecret(parts.join(':'))).toThrow();
  });

  it('computes deterministic SHA-256 hashes via streaming', async () => {
    const tmpFile = path.join(os.tmpdir(), `telecloud-hash-${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, 'hello telecloud');
    try {
      const hash = await computeFileSha256(tmpFile);
      const expected = crypto.createHash('sha256').update('hello telecloud').digest('hex');
      expect(hash).toHaveLength(64);
      expect(hash).toBe(expected);
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });
});

describe('File sanitization & classification', () => {
  it('prevents path traversal and illegal characters', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('report<2026>:final?.pdf')).toBe('report_2026__final_.pdf');
    expect(sanitizeFilename('   ')).toBe('archivo_sin_nombre');
  });

  it('classifies categories accurately', () => {
    expect(classifyFileCategory('image/jpeg', 'jpg')).toBe('photo');
    expect(classifyFileCategory('video/mp4', 'mp4')).toBe('video');
    expect(classifyFileCategory('application/pdf', 'pdf')).toBe('document');
    expect(classifyFileCategory('audio/mpeg', 'mp3')).toBe('audio');
    expect(classifyFileCategory('application/zip', 'zip')).toBe('other');
    expect(extractExtension('Vacaciones.Final.JPG')).toBe('jpg');
    expect(buildContentDisposition('Informe 2026.pdf', false)).toContain('attachment;');
  });
});

describe('Controlled retry & FLOOD_WAIT handling', () => {
  it('extracts FLOOD_WAIT duration from Telegram errors', () => {
    expect(extractFloodWaitSeconds({ seconds: 15 })).toBe(15);
    expect(extractFloodWaitSeconds({ errorMessage: 'FLOOD_WAIT_42' })).toBe(42);
    expect(extractFloodWaitSeconds(new Error('Normal network error'))).toBeNull();
  });

  it('retries transient failures and succeeds', async () => {
    let attempts = 0;
    const result = await withControlledRetry(
      async () => {
        attempts += 1;
        if (attempts < 2) throw new Error('Transient timeout');
        return 'ok';
      },
      { maxAttempts: 3, baseDelayMs: 10 }
    );
    expect(result).toBe('ok');
    expect(attempts).toBe(2);
  });
});

describe('LocalMockStorageProvider', () => {
  it('uploads, streams partial byte ranges, lists, and deletes blobs', async () => {
    const provider = new LocalMockStorageProvider();
    expect(provider.isSimulated).toBe(true);

    const tmpFile = path.join(os.tmpdir(), `telecloud-mock-${Date.now()}.txt`);
    const content = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    fs.writeFileSync(tmpFile, content);

    try {
      const uploaded = await provider.uploadFile({
        userId: 'unit-test-user',
        channelExternalId: 'unit-test-channel',
        filePath: tmpFile,
        fileName: 'sample.txt',
        mimeType: 'text/plain',
        sizeBytes: Buffer.byteLength(content),
        sha256Hash: 'abc123',
      });

      expect(uploaded.providerType).toBe('mock');

      const { stream } = await provider.createReadStream({
        userId: 'unit-test-user',
        externalChannelId: 'unit-test-channel',
        externalMessageId: uploaded.externalMessageId,
        start: 10,
        end: 15,
      });

      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      expect(Buffer.concat(chunks).toString('utf8')).toBe('ABCDEF');

      const listed = await provider.listChannelFiles('unit-test-user', 'unit-test-channel');
      expect(listed.some((item) => item.externalMessageId === uploaded.externalMessageId)).toBe(true);

      await provider.deleteFile({
        userId: 'unit-test-user',
        externalChannelId: 'unit-test-channel',
        externalMessageId: uploaded.externalMessageId,
      });

      const existsAfter = await provider.checkObjectExists({
        userId: 'unit-test-user',
        externalChannelId: 'unit-test-channel',
        externalMessageId: uploaded.externalMessageId,
      });
      expect(existsAfter).toBe(false);
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });
});
