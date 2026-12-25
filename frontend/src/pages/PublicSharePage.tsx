import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Cloud,
  Lock,
  Eye,
  EyeOff,
  Download,
  FileArchive,
  Folder,
  ChevronRight,
  ShieldAlert,
  Clock,
  X,
  ZoomIn,
  ZoomOut,
  ShieldCheck,
} from 'lucide-react';
import { API_BASE, apiRequest } from '@/lib/api';
import { PublicSharedFile, PublicSharePayload } from '@/types/api';
import { formatBytes, formatDate } from '@/lib/utils';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import { FileCategoryIcon } from '@/components/files/FileIcon';

const TEXT_EXTS = new Set(['txt', 'md', 'json', 'csv', 'xml', 'log', 'yaml', 'yml', 'ts', 'js', 'css', 'html']);

function publicStreamUrl(token: string, fileId?: string) {
  return `${API_BASE}/public/share/${token}/stream${fileId ? `?fileId=${fileId}` : ''}`;
}
function publicThumbUrl(token: string, fileId?: string) {
  return `${API_BASE}/public/share/${token}/thumbnail${fileId ? `?fileId=${fileId}` : ''}`;
}
function publicDownloadUrl(token: string, fileId?: string) {
  return `${API_BASE}/public/share/${token}/download${fileId ? `?fileId=${fileId}` : ''}`;
}
function publicZipUrl(token: string, folderId?: string) {
  return `${API_BASE}/public/share/${token}/download-zip${folderId ? `?folderId=${folderId}` : ''}`;
}

function PublicFileViewer({
  token,
  file,
  allowDownload,
  inFolder,
}: {
  token: string;
  file: PublicSharedFile;
  allowDownload: boolean;
  inFolder?: boolean;
}) {
  const [zoom, setZoom] = useState(1);
  const [textContent, setTextContent] = useState<string | null>(null);

  const ext = file.extension.toLowerCase();
  const isImage = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'].includes(ext) || file.category === 'photo';
  const isPdf = ext === 'pdf' || file.mimeType === 'application/pdf';
  const isVideo = file.category === 'video' || ['mp4', 'webm'].includes(ext);
  const isAudio = file.category === 'audio' || ['mp3', 'wav', 'ogg'].includes(ext);
  const isText = file.mimeType.startsWith('text/') || TEXT_EXTS.has(ext);

  const streamUrl = publicStreamUrl(token, inFolder ? file.id : undefined);

  useEffect(() => {
    setZoom(1);
    setTextContent(null);
    if (!isText) return;
    apiRequest<{ content: string }>(
      `/public/share/${token}/preview-text${inFolder ? `?fileId=${file.id}` : ''}`
    )
      .then((res) => setTextContent(res.content))
      .catch(() => setTextContent('No se pudo cargar la vista previa de texto.'));
  }, [token, file.id, isText, inFolder]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <FileCategoryIcon category={file.category} extension={file.extension} className="h-6 w-6 shrink-0" />
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-foreground">{file.customName}</h2>
            <p className="text-xs text-muted-foreground">
              {formatBytes(file.sizeBytes)} · {file.mimeType}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isImage && (
            <>
              <Button size="icon" variant="outline" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}>
                <ZoomOut className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="outline" onClick={() => setZoom((z) => Math.min(3, z + 0.25))}>
                <ZoomIn className="h-4 w-4" />
              </Button>
            </>
          )}
          {allowDownload ? (
            <a
              href={publicDownloadUrl(token, inFolder ? file.id : undefined)}
              download
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
            >
              <Download className="h-4 w-4" /> Descargar
            </a>
          ) : (
            <Badge variant="warning">Solo lectura · Descarga desactivada</Badge>
          )}
        </div>
      </div>

      <div className="flex min-h-[380px] items-center justify-center overflow-auto rounded-2xl border border-border bg-muted/40 p-4">
        {isImage && (
          <img
            src={streamUrl}
            alt={file.customName}
            style={{ transform: `scale(${zoom})` }}
            className="max-h-[70vh] max-w-full rounded-xl object-contain shadow-lg transition-transform"
          />
        )}
        {isPdf && (
          <iframe
            src={streamUrl}
            title={file.customName}
            className="h-[72vh] w-full rounded-xl border border-border bg-white"
          />
        )}
        {isVideo && (
          <video src={streamUrl} controls className="max-h-[72vh] w-full max-w-4xl rounded-xl bg-black" />
        )}
        {isAudio && (
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 text-center shadow">
            <FileCategoryIcon category="audio" extension={file.extension} className="mx-auto h-12 w-12" />
            <p className="font-semibold text-foreground">{file.customName}</p>
            <audio src={streamUrl} controls className="w-full" />
          </div>
        )}
        {isText && (
          <pre className="max-h-[70vh] w-full overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-100">
            {textContent ?? 'Cargando...'}
          </pre>
        )}
        {!isImage && !isPdf && !isVideo && !isAudio && !isText && (
          <div className="py-12 text-center">
            <FileCategoryIcon category={file.category} extension={file.extension} className="mx-auto mb-3 h-14 w-14" />
            <p className="text-sm font-medium text-foreground">
              Este formato no tiene vista previa directa en el navegador.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {allowDownload
                ? 'Usa el botón Descargar para abrirlo en tu equipo.'
                : 'El propietario deshabilitó la descarga para este archivo.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export function PublicSharePage() {
  const { token = '' } = useParams();
  const [payload, setPayload] = useState<PublicSharePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);

  // Unlock form state
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  // Folder browsing & preview modal
  const [previewFile, setPreviewFile] = useState<PublicSharedFile | null>(null);

  const loadShare = async (folderId?: string, countView = true) => {
    setLoading(true);
    setFatalError(null);
    try {
      const qs = new URLSearchParams();
      if (folderId) qs.set('folderId', folderId);
      if (!countView) qs.set('countView', 'false');
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const res = await apiRequest<PublicSharePayload>(`/public/share/${token}${query}`);
      setPayload(res);
    } catch (err) {
      setFatalError((err as Error).message || 'No se pudo cargar este enlace compartido.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadShare(undefined, true);
  }, [token]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setUnlockError('');
    setUnlocking(true);
    try {
      await apiRequest(`/public/share/${token}/unlock`, {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      });
      setCode('');
      await loadShare(undefined, true);
    } catch (err) {
      setUnlockError((err as Error).message || 'Código de seguridad incorrecto.');
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Public Header */}
      <header className="border-b border-border bg-card/85 px-4 py-3 backdrop-blur-md lg:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold">TeleCloud</span>
              <p className="text-[11px] text-muted-foreground">Enlace compartido seguro</p>
            </div>
          </div>

          {payload?.expiresAt && (
            <Badge variant="secondary" className="hidden sm:inline-flex">
              <Clock className="h-3 w-3" /> Expira: {formatDate(payload.expiresAt)}
            </Badge>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl p-4 lg:p-8">
        {loading ? (
          <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3">
            <div className="h-9 w-9 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            <p className="text-sm text-muted-foreground">Verificando enlace compartido...</p>
          </div>
        ) : fatalError ? (
          <div className="mx-auto mt-16 max-w-md">
            <Card className="p-8 text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/15 text-destructive">
                <ShieldAlert className="h-7 w-7" />
              </div>
              <h1 className="text-lg font-bold text-foreground">Enlace no disponible</h1>
              <p className="mt-2 text-sm text-muted-foreground">{fatalError}</p>
            </Card>
          </div>
        ) : payload?.locked ? (
          <div className="mx-auto mt-14 max-w-md">
            <Card className="p-8 shadow-xl">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-primary">
                <Lock className="h-7 w-7" />
              </div>
              <h1 className="text-center text-xl font-bold text-foreground">Contenido protegido</h1>
              <p className="mt-1.5 text-center text-sm text-muted-foreground">
                Ingresa el código de seguridad para acceder a{' '}
                <strong className="text-foreground">{payload.title}</strong>.
              </p>

              {unlockError && (
                <div className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-center text-xs text-destructive">
                  {unlockError}
                </div>
              )}

              <form onSubmit={handleUnlock} className="mt-6 space-y-4">
                <div className="relative">
                  <Input
                    autoFocus
                    type={showCode ? 'text' : 'password'}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Código de seguridad"
                    className="h-11 pr-10 text-center font-mono text-base tracking-wider"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowCode((v) => !v)}
                    aria-label="Mostrar u ocultar código"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                <Button type="submit" className="h-10 w-full" disabled={unlocking}>
                  <ShieldCheck className="h-4 w-4" />
                  {unlocking ? 'Verificando...' : 'Desbloquear contenido'}
                </Button>
              </form>
            </Card>
          </div>
        ) : payload?.resourceType === 'file' && payload.file ? (
          <Card className="p-5 lg:p-6">
            <PublicFileViewer
              token={token}
              file={payload.file}
              allowDownload={payload.allowDownload}
            />
          </Card>
        ) : payload?.resourceType === 'folder' ? (
          <div className="space-y-6">
            {/* Folder Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-foreground">{payload.title}</h1>
                <nav className="mt-1 flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
                  {(payload.breadcrumbs || []).map((crumb, idx) => (
                    <React.Fragment key={crumb.id}>
                      {idx > 0 && <ChevronRight className="h-3.5 w-3.5" />}
                      <button
                        type="button"
                        onClick={() => void loadShare(crumb.id, false)}
                        className="rounded-md px-1.5 py-0.5 hover:bg-muted hover:text-foreground"
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  ))}
                </nav>
              </div>

              {payload.allowDownload ? (
                <a
                  href={publicZipUrl(token, payload.currentFolderId)}
                  download
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
                >
                  <FileArchive className="h-4 w-4" /> Descargar carpeta en ZIP
                </a>
              ) : (
                <Badge variant="warning">Solo lectura · Descargas desactivadas</Badge>
              )}
            </div>

            {/* Subfolders */}
            {(payload.folders?.length || 0) > 0 && (
              <div>
                <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Carpetas
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                  {payload.folders!.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => void loadShare(f.id, false)}
                      className="flex items-center gap-3 rounded-xl border border-border bg-card p-3 text-left shadow-sm transition-all hover:border-primary/40 hover:shadow-md"
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600">
                        <Folder className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{f.name}</p>
                        <p className="text-[11px] text-muted-foreground">{f.fileCount} archivos</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Files */}
            <div>
              <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Archivos ({payload.files?.length || 0})
              </h2>
              {!payload.files?.length ? (
                <Card className="p-10 text-center text-sm text-muted-foreground">
                  No hay archivos en esta carpeta.
                </Card>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                  {payload.files.map((file) => (
                    <Card
                      key={file.id}
                      className="group overflow-hidden transition-all hover:border-primary/40 hover:shadow-md"
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewFile(file)}
                        className="flex h-36 w-full items-center justify-center overflow-hidden bg-muted/40"
                      >
                        {file.hasThumbnail || file.category === 'photo' ? (
                          <img
                            src={
                              file.hasThumbnail
                                ? publicThumbUrl(token, file.id)
                                : publicStreamUrl(token, file.id)
                            }
                            alt={file.customName}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <FileCategoryIcon
                            category={file.category}
                            extension={file.extension}
                            className="h-12 w-12"
                          />
                        )}
                      </button>
                      <div className="flex items-center justify-between gap-2 p-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">{file.customName}</p>
                          <p className="text-[11px] text-muted-foreground">{formatBytes(file.sizeBytes)}</p>
                        </div>
                        {payload.allowDownload && (
                          <a
                            href={publicDownloadUrl(token, file.id)}
                            download
                            title="Descargar"
                            className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>

            {/* Public Preview Overlay for Folder Files */}
            {previewFile && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setPreviewFile(null);
                }}
              >
                <Card className="relative max-h-[92vh] w-full max-w-5xl overflow-y-auto p-5">
                  <button
                    type="button"
                    onClick={() => setPreviewFile(null)}
                    aria-label="Cerrar vista previa"
                    className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-5 w-5" />
                  </button>
                  <div className="pr-8">
                    <PublicFileViewer
                      token={token}
                      file={previewFile}
                      allowDownload={payload.allowDownload}
                      inFolder
                    />
                  </div>
                </Card>
              </div>
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}
