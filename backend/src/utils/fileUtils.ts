import path from 'path';

export type FileCategory = 'photo' | 'video' | 'document' | 'audio' | 'other';

const PHOTO_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'bmp', 'avif', 'svg']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', '3gp', 'ogg']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'opus', 'wma']);
const DOC_EXTS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'odt', 'ods', 'odp', 'txt', 'md', 'csv', 'json', 'xml', 'rtf', 'log', 'yaml', 'yml',
]);

/**
 * Sanitizes a user-provided filename to prevent path traversal, null bytes, and OS-illegal characters.
 */
export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'archivo_sin_nombre');
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\.\.+/g, '.')
    .trim();

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'archivo_sin_nombre';
  }
  return cleaned.slice(0, 240);
}

export function sanitizeFolderName(rawName: string): string {
  const cleaned = (rawName || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .trim();
  return cleaned.slice(0, 180);
}

export function extractExtension(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase().replace(/^\./, '');
  return ext.slice(0, 32);
}

export function classifyFileCategory(mimeType: string, extension: string): FileCategory {
  const mime = (mimeType || '').toLowerCase();
  const ext = (extension || '').toLowerCase();

  if (mime.startsWith('image/') || PHOTO_EXTS.has(ext)) return 'photo';
  if (mime.startsWith('video/') || (VIDEO_EXTS.has(ext) && !mime.startsWith('audio/'))) return 'video';
  if (mime.startsWith('audio/') || AUDIO_EXTS.has(ext)) return 'audio';
  if (
    mime === 'application/pdf' ||
    mime.startsWith('text/') ||
    mime.includes('wordprocessingml') ||
    mime.includes('spreadsheetml') ||
    mime.includes('presentationml') ||
    mime.includes('msword') ||
    mime.includes('ms-excel') ||
    mime.includes('ms-powerpoint') ||
    mime === 'application/json' ||
    DOC_EXTS.has(ext)
  ) {
    return 'document';
  }
  return 'other';
}

export function normalizeMimeType(mimeType: string | undefined, extension: string): string {
  if (mimeType && mimeType !== 'application/octet-stream') {
    return mimeType.toLowerCase().slice(0, 191);
  }
  const extMap: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    pdf: 'application/pdf',
    txt: 'text/plain',
    md: 'text/markdown',
    json: 'application/json',
    csv: 'text/csv',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
  return extMap[extension.toLowerCase()] || mimeType || 'application/octet-stream';
}

export function buildContentDisposition(fileName: string, inline = false): string {
  const safe = sanitizeFilename(fileName);
  const asciiFallback = safe.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  const encoded = encodeURIComponent(safe);
  const type = inline ? 'inline' : 'attachment';
  return `${type}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
