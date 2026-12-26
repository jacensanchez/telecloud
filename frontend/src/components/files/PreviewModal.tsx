import { useEffect, useState } from 'react';
import { X, Download, ZoomIn, ZoomOut, RotateCcw, ShieldAlert, Share2 } from 'lucide-react';
import { FileItem } from '@/types/api';
import { apiRequest, getFileDownloadUrl, getFileStreamUrl } from '@/lib/api';
import { formatBytes, formatDate } from '@/lib/utils';
import { Button } from '@/components/ui/primitives';
import { FileCategoryIcon } from './FileIcon';

const TEXT_EXTS = new Set(['txt', 'md', 'json', 'csv', 'xml', 'log', 'yaml', 'yml', 'ts', 'js', 'css', 'html']);
const OFFICE_EXTS = new Set(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp']);

export function PreviewModal({
  file,
  onClose,
  onShare,
}: {
  file: FileItem | null;
  onClose: () => void;
  onShare?: (file: FileItem) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [textPreview, setTextPreview] = useState<{ content: string; truncated: boolean } | null>(null);
  const [loadingText, setLoadingText] = useState(false);

  const isImage = file && ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'].includes(file.extension.toLowerCase());
  const isPdf = file && (file.extension.toLowerCase() === 'pdf' || file.mimeType === 'application/pdf');
  const isVideo = file && (file.category === 'video' || ['mp4', 'webm'].includes(file.extension.toLowerCase()));
  const isAudio = file && (file.category === 'audio' || ['mp3', 'wav', 'ogg'].includes(file.extension.toLowerCase()));
  const isText = file && (file.mimeType.startsWith('text/') || TEXT_EXTS.has(file.extension.toLowerCase()));
  const isOffice = file && OFFICE_EXTS.has(file.extension.toLowerCase());

  useEffect(() => {
    setZoom(1);
    setTextPreview(null);
    if (!file || !isText) return;

    let cancelled = false;
    setLoadingText(true);
    apiRequest<{ content: string; truncated: boolean }>(`/files/${file.id}/preview-text`)
      .then((res) => {
        if (!cancelled) setTextPreview(res);
      })
      .catch(() => {
        if (!cancelled) setTextPreview({ content: 'No se pudo cargar la vista previa de texto.', truncated: false });
      })
      .finally(() => {
        if (!cancelled) setLoadingText(false);
      });

    return () => {
      cancelled = true;
    };
  }, [file, isText]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!file) return null;

  const streamUrl = getFileStreamUrl(file.id);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={`Vista previa de ${file.customName}`}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <FileCategoryIcon category={file.category} extension={file.extension} className="h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{file.customName}</h2>
            <p className="text-xs text-slate-400">
              {formatBytes(file.sizeBytes)} · {file.mimeType} · {formatDate(file.createdAt)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isImage && (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="text-white hover:bg-white/10"
                onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                title="Alejar"
              >
                <ZoomOut className="h-4 w-4" />
              </Button>
              <span className="min-w-[3rem] text-center text-xs text-slate-300">
                {Math.round(zoom * 100)}%
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="text-white hover:bg-white/10"
                onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                title="Acercar"
              >
                <ZoomIn className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-white hover:bg-white/10"
                onClick={() => setZoom(1)}
                title="Restablecer zoom"
              >
                <RotateCcw className="h-4 w-4" />
              </Button>
            </>
          )}
          {onShare && (
            <Button size="sm" variant="outline" className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => onShare(file)}>
              <Share2 className="h-4 w-4" /> Compartir
            </Button>
          )}
          <a
            href={getFileDownloadUrl(file.id)}
            download
            className="inline-flex h-8 items-center justify-center gap-2 rounded-md bg-secondary px-3 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
          >
            <Download className="h-4 w-4" /> Descargar
          </a>
          <Button
            variant="ghost"
            size="icon"
            className="text-white hover:bg-white/10"
            onClick={onClose}
            aria-label="Cerrar vista previa"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>
      </div>

      {/* Content — clicking anywhere on the dark backdrop closes the preview */}
      <div
        className="flex flex-1 items-center justify-center overflow-auto p-6"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {isImage && (
          <img
            src={streamUrl}
            alt={file.customName}
            style={{ transform: `scale(${zoom})` }}
            className="max-h-full max-w-full rounded-lg object-contain shadow-2xl transition-transform duration-200"
          />
        )}

        {isPdf && (
          <iframe
            src={streamUrl}
            title={file.customName}
            className="h-full w-full max-w-5xl rounded-xl border border-white/10 bg-white"
          />
        )}

        {isVideo && (
          <video
            src={streamUrl}
            controls
            autoPlay
            className="max-h-full w-full max-w-5xl rounded-xl bg-black shadow-2xl"
          >
            Tu navegador no soporta la reproducción de este video.
          </video>
        )}

        {isAudio && (
          <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-slate-900 p-8 text-center text-white shadow-2xl">
            <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-2xl bg-pink-500/20">
              <FileCategoryIcon category="audio" extension={file.extension} className="h-10 w-10" />
            </div>
            <h3 className="text-base font-semibold">{file.customName}</h3>
            <p className="mt-1 text-xs text-slate-400">{formatBytes(file.sizeBytes)}</p>
            <audio src={streamUrl} controls className="mt-6 w-full" />
          </div>
        )}

        {isText && (
          <div className="flex h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-white/15 bg-slate-900 text-slate-100">
            {textPreview?.truncated && (
              <div className="border-b border-white/10 bg-amber-500/15 px-4 py-2 text-xs text-amber-300">
                Mostrando los primeros 256 KB del archivo. Descarga el archivo original para verlo completo.
              </div>
            )}
            <pre className="flex-1 overflow-auto p-5 font-mono text-xs leading-relaxed">
              {loadingText ? 'Cargando contenido...' : textPreview?.content || ''}
            </pre>
          </div>
        )}

        {!isImage && !isPdf && !isVideo && !isAudio && !isText && (
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-900 p-8 text-center text-white shadow-2xl">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10">
              <FileCategoryIcon category={file.category} extension={file.extension} className="h-9 w-9" />
            </div>
            <h3 className="text-base font-semibold">{file.customName}</h3>
            <p className="mt-1 text-xs text-slate-400">
              {file.mimeType} · {formatBytes(file.sizeBytes)}
            </p>
            {isOffice ? (
              <div className="mt-4 flex items-start gap-2 rounded-xl bg-sky-500/15 p-3 text-left text-xs text-sky-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Por privacidad, TeleCloud no envía documentos privados de Office a visores públicos externos.
                  Descarga el archivo para abrirlo de forma segura en tu equipo.
                </span>
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-400">
                Este formato no tiene vista previa directa en el navegador.
              </p>
            )}
            <a href={getFileDownloadUrl(file.id)} download className="mt-6 inline-block">
              <Button>
                <Download className="h-4 w-4" /> Descargar archivo original
              </Button>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
