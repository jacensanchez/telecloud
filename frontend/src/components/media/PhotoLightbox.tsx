import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Info,
  Pause,
  Play,
  Star,
  X,
  ZoomIn,
  ZoomOut,
  MapPin,
  Camera,
  Calendar,
  Share2,
} from 'lucide-react';
import { FileItem } from '@/types/api';
import { apiRequest, getFileDownloadUrl, getFileStreamUrl } from '@/lib/api';
import { formatBytes, formatDate } from '@/lib/utils';
import { Button } from '@/components/ui/primitives';

export function PhotoLightbox({
  items,
  currentIndex,
  onChangeIndex,
  onClose,
  onToggleFavorite,
  onShare,
}: {
  items: FileItem[];
  currentIndex: number | null;
  onChangeIndex: (idx: number) => void;
  onClose: () => void;
  onToggleFavorite: (file: FileItem) => void;
  onShare?: (file: FileItem) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [slideshow, setSlideshow] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const file = currentIndex !== null ? items[currentIndex] : null;

  useEffect(() => {
    setZoom(1);
    if (currentIndex === null) return;
    // Preload adjacent photos in browser & warm server media buffer for instant switching
    const adjacent = [items[currentIndex + 1], items[currentIndex - 1]].filter(Boolean);
    for (const adj of adjacent) {
      if (adj.category === 'photo') {
        const img = new Image();
        img.src = getFileStreamUrl(adj.id);
        apiRequest(`/files/${adj.id}/prefetch`, { method: 'POST' }).catch(() => undefined);
      }
    }
  }, [currentIndex, items]);

  useEffect(() => {
    if (currentIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && currentIndex < items.length - 1) onChangeIndex(currentIndex + 1);
      if (e.key === 'ArrowLeft' && currentIndex > 0) onChangeIndex(currentIndex - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentIndex, items.length, onChangeIndex, onClose]);

  useEffect(() => {
    if (!slideshow || currentIndex === null || items.length <= 1) return;
    const timer = window.setInterval(() => {
      onChangeIndex((currentIndex + 1) % items.length);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [slideshow, currentIndex, items.length, onChangeIndex]);

  if (currentIndex === null || !file) return null;

  const streamUrl = getFileStreamUrl(file.id);

  return (
    <div
      className="fixed inset-0 z-50 flex bg-black text-white"
      role="dialog"
      aria-modal="true"
      aria-label={file.customName}
    >
      <div className="relative flex flex-1 flex-col">
        {/* Top bar */}
        <div className="flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{file.customName}</p>
            <p className="text-xs text-slate-400">
              {currentIndex + 1} de {items.length} · {formatDate(file.capturedAt || file.createdAt)}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {file.category === 'photo' && (
              <>
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-white hover:bg-white/15"
                  onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
                  title="Alejar"
                >
                  <ZoomOut className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-white hover:bg-white/15"
                  onClick={() => setZoom((z) => Math.min(3, z + 0.5))}
                  title="Acercar"
                >
                  <ZoomIn className="h-4 w-4" />
                </Button>
              </>
            )}
            <Button
              size="icon"
              variant="ghost"
              className="text-white hover:bg-white/15"
              onClick={() => setSlideshow((s) => !s)}
              title={slideshow ? 'Pausar presentación' : 'Presentación de diapositivas'}
            >
              {slideshow ? <Pause className="h-4 w-4 text-sky-400" /> : <Play className="h-4 w-4" />}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="text-white hover:bg-white/15"
              onClick={() => onToggleFavorite(file)}
              title="Favorito"
            >
              <Star
                className={`h-4 w-4 ${file.isFavorite ? 'fill-amber-400 text-amber-400' : ''}`}
              />
            </Button>
            {onShare && (
              <Button
                size="icon"
                variant="ghost"
                className="text-white hover:bg-white/15"
                onClick={() => onShare(file)}
                title="Compartir"
              >
                <Share2 className="h-4 w-4" />
              </Button>
            )}
            <Button
              size="icon"
              variant="ghost"
              className="text-white hover:bg-white/15"
              onClick={() => setShowInfo((v) => !v)}
              title="Información y EXIF"
            >
              <Info className={`h-4 w-4 ${showInfo ? 'text-sky-400' : ''}`} />
            </Button>
            <a href={getFileDownloadUrl(file.id)} download>
              <Button size="icon" variant="ghost" className="text-white hover:bg-white/15" title="Descargar original">
                <Download className="h-4 w-4" />
              </Button>
            </a>
            <Button
              size="icon"
              variant="ghost"
              className="text-white hover:bg-white/15"
              onClick={onClose}
              aria-label="Cerrar"
            >
              <X className="h-5 w-5" />
            </Button>
          </div>
        </div>

        {/* Media canvas — clicking the dark background closes Lightbox */}
        <div
          className="relative flex flex-1 items-center justify-center overflow-hidden p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          {currentIndex > 0 && (
            <button
              type="button"
              onClick={() => onChangeIndex(currentIndex - 1)}
              aria-label="Anterior"
              className="absolute left-4 z-10 rounded-full bg-black/50 p-3 text-white hover:bg-black/80"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}

          {file.category === 'video' ? (
            <video
              key={file.id}
              src={streamUrl}
              controls
              autoPlay
              className="max-h-full max-w-full rounded-lg"
            />
          ) : (
            <img
              key={file.id}
              src={streamUrl}
              alt={file.customName}
              style={{ transform: `scale(${zoom})` }}
              className="max-h-full max-w-full object-contain transition-transform duration-200"
            />
          )}

          {currentIndex < items.length - 1 && (
            <button
              type="button"
              onClick={() => onChangeIndex(currentIndex + 1)}
              aria-label="Siguiente"
              className="absolute right-4 z-10 rounded-full bg-black/50 p-3 text-white hover:bg-black/80"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          )}
        </div>
      </div>

      {/* Info Sidebar */}
      {showInfo && (
        <aside className="w-80 overflow-y-auto border-l border-white/10 bg-slate-950 p-5 text-sm">
          <h3 className="mb-4 font-semibold">Información multimedia</h3>
          <div className="space-y-3 text-xs text-slate-300">
            <div className="flex items-start gap-2.5">
              <Calendar className="mt-0.5 h-4 w-4 text-sky-400" />
              <div>
                <p className="text-slate-400">Fecha de captura</p>
                <p className="font-medium text-white">{formatDate(file.capturedAt || file.createdAt)}</p>
              </div>
            </div>
            <div>
              <p className="text-slate-400">Archivo original</p>
              <p className="break-all font-medium text-white">{file.originalName}</p>
              <p className="text-slate-400">
                {formatBytes(file.sizeBytes)}
                {file.mediaWidth && file.mediaHeight ? ` · ${file.mediaWidth} × ${file.mediaHeight} px` : ''}
              </p>
            </div>
            {file.locationName && (
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 text-emerald-400" />
                <div>
                  <p className="text-slate-400">Ubicación GPS</p>
                  <p className="font-mono text-white">{file.locationName}</p>
                </div>
              </div>
            )}
            {file.exif && Object.keys(file.exif).length > 0 && (
              <div className="border-t border-white/10 pt-3">
                <p className="mb-2 flex items-center gap-1.5 font-semibold text-white">
                  <Camera className="h-4 w-4 text-sky-400" /> Metadatos EXIF
                </p>
                <div className="space-y-1.5">
                  {Object.entries(file.exif).map(([key, value]) => (
                    <div key={key} className="flex justify-between gap-2">
                      <span className="text-slate-400">{key}</span>
                      <span className="truncate font-mono text-white">{String(value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
