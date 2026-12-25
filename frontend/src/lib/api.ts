import { getCsrfToken } from './utils';

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || '/api';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function rawFetch(endpoint: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers);

  if (!(init.body instanceof FormData) && !headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const csrf = getCsrfToken();
    if (csrf) {
      headers.set('X-CSRF-Token', csrf);
    }
  }

  return fetch(`${API_BASE}${endpoint}`, {
    ...init,
    method,
    headers,
    credentials: 'include',
  });
}

export async function apiRequest<T>(endpoint: string, init: RequestInit = {}): Promise<T> {
  let res = await rawFetch(endpoint, init);

  if (res.status === 401 && !endpoint.startsWith('/auth/')) {
    const refreshRes = await rawFetch('/auth/refresh', { method: 'POST' });
    if (refreshRes.ok) {
      res = await rawFetch(endpoint, init);
    }
  }

  if (!res.ok) {
    let message = `Error HTTP ${res.status}`;
    let code = 'API_ERROR';
    try {
      const body = await res.json();
      if (body?.error?.message) message = body.error.message;
      if (body?.error?.code) code = body.error.code;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(message, res.status, code);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export function getFileStreamUrl(fileId: string): string {
  return `${API_BASE}/files/${fileId}/stream`;
}

export function getFileDownloadUrl(fileId: string): string {
  return `${API_BASE}/files/${fileId}/download`;
}

export function getFileThumbnailUrl(fileId: string): string {
  return `${API_BASE}/files/${fileId}/thumbnail`;
}

export function getFolderZipUrl(folderId: string): string {
  return `${API_BASE}/folders/${folderId}/download-zip`;
}

export function getAlbumZipUrl(albumId: string): string {
  return `${API_BASE}/albums/${albumId}/download-zip`;
}

export async function downloadSelectionZip(fileIds: string[], name = 'telecloud-seleccion'): Promise<void> {
  const res = await rawFetch('/files/download-zip', {
    method: 'POST',
    body: JSON.stringify({ fileIds, name }),
  });
  if (!res.ok) {
    throw new Error('No se pudo generar el archivo ZIP.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function uploadGeneratedThumbnail(fileId: string, blob: Blob): Promise<void> {
  const formData = new FormData();
  formData.append('thumbnail', blob, 'thumbnail.webp');
  await rawFetch(`/files/${fileId}/thumbnail`, {
    method: 'POST',
    body: formData,
  });
}

export interface UploadProgressCallbacks {
  onProgress: (loaded: number, total: number) => void;
  signal?: AbortSignal;
}

export function uploadFileWithProgress(
  file: File,
  folderId: string | null,
  relativePath: string | undefined,
  callbacks: UploadProgressCallbacks,
  options?: { compressPhotos?: boolean }
): Promise<{ uploaded: Array<{ file: unknown; deduplicated: boolean; compressed?: boolean }> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('files', file);
    if (folderId) formData.append('folderId', folderId);
    if (relativePath) formData.append('relativePaths', JSON.stringify([relativePath]));
    if (options?.compressPhotos !== undefined) {
      formData.append('compressPhotos', String(options.compressPhotos));
    }

    xhr.open('POST', `${API_BASE}/files/upload`, true);
    xhr.withCredentials = true;

    const csrf = getCsrfToken();
    if (csrf) {
      xhr.setRequestHeader('X-CSRF-Token', csrf);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        callbacks.onProgress(ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error('Respuesta inválida del servidor al subir el archivo.'));
        }
      } else {
        let msg = `Error al subir (${xhr.status})`;
        try {
          const errJson = JSON.parse(xhr.responseText);
          if (errJson?.error?.message) msg = errJson.error.message;
        } catch {
          // ignore
        }
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => reject(new Error('Error de red durante la transferencia.'));
    xhr.onabort = () => reject(new Error('Transferencia cancelada por el usuario.'));

    if (callbacks.signal) {
      if (callbacks.signal.aborted) {
        xhr.abort();
        return;
      }
      callbacks.signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }

    xhr.send(formData);
  });
}
