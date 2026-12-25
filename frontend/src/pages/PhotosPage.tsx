import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Film,
  Image as ImageIcon,
  Star,
  Calendar,
  FolderPlus,
  CheckCircle2,
  Play,
} from 'lucide-react';
import { apiRequest, getFileStreamUrl, getFileThumbnailUrl } from '@/lib/api';
import { AlbumSummary, FileItem } from '@/types/api';
import { cn, formatBytes } from '@/lib/utils';
import { Badge, Button, EmptyState, Input, Modal } from '@/components/ui/primitives';
import { PhotoLightbox } from '@/components/media/PhotoLightbox';
import { SmartThumbnail } from '@/components/files/SmartThumbnail';

type GroupGranularity = 'day' | 'month' | 'year';

function formatGroupKey(iso: string, granularity: GroupGranularity): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sin fecha';
  if (granularity === 'year') {
    return String(d.getFullYear());
  }
  if (granularity === 'month') {
    return new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(d);
  }
  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

export function PhotosPage({ mediaType = 'photo' }: { mediaType?: 'photo' | 'video' | 'all' }) {
  const queryClient = useQueryClient();
  const [granularity, setGranularity] = useState<GroupGranularity>('day');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [albumModalOpen, setAlbumModalOpen] = useState(false);
  const [targetAlbumId, setTargetAlbumId] = useState('');
  const [newAlbumName, setNewAlbumName] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['media', mediaType, onlyFavorites, dateFrom, dateTo],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set('type', mediaType);
      if (onlyFavorites) params.set('favorites', 'true');
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      return apiRequest<{ items: FileItem[] }>(`/files/media?${params.toString()}`);
    },
  });

  const { data: albumsData } = useQuery({
    queryKey: ['albums'],
    queryFn: () => apiRequest<{ albums: AlbumSummary[] }>('/albums'),
    enabled: albumModalOpen,
  });

  const items = data?.items || [];

  const grouped = useMemo(() => {
    const map = new Map<string, Array<{ item: FileItem; flatIndex: number }>>();
    items.forEach((item, flatIndex) => {
      const key = formatGroupKey(item.capturedAt || item.createdAt, granularity);
      const list = map.get(key) || [];
      list.push({ item, flatIndex });
      map.set(key, list);
    });
    return Array.from(map.entries());
  }, [items, granularity]);

  const toggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleFavorite = async (file: FileItem) => {
    await apiRequest(`/files/${file.id}/favorite`, { method: 'POST' });
    queryClient.invalidateQueries({ queryKey: ['media'] });
    queryClient.invalidateQueries({ queryKey: ['files'] });
  };

  const handleAddToAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.size === 0) return;

    let albumIdToUse = targetAlbumId;
    if (!albumIdToUse && newAlbumName.trim()) {
      const created = await apiRequest<{ album: { id: string } }>('/albums', {
        method: 'POST',
        body: JSON.stringify({ name: newAlbumName.trim() }),
      });
      albumIdToUse = created.album.id;
    }

    if (!albumIdToUse) return;
    await apiRequest(`/albums/${albumIdToUse}/files`, {
      method: 'POST',
      body: JSON.stringify({ fileIds: Array.from(selectedIds) }),
    });
    setAlbumModalOpen(false);
    setTargetAlbumId('');
    setNewAlbumName('');
    setSelectedIds(new Set());
    queryClient.invalidateQueries({ queryKey: ['albums'] });
  };

  const title = mediaType === 'video' ? 'Videos' : mediaType === 'photo' ? 'Fotografías' : 'Galería multimedia';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          <p className="text-sm text-muted-foreground">
            Conservación en calidad original sin compresión · Agrupación cronológica
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.size > 0 && (
            <Button size="sm" onClick={() => setAlbumModalOpen(true)}>
              <FolderPlus className="h-4 w-4" /> Añadir {selectedIds.size} a álbum
            </Button>
          )}

          <Button
            size="sm"
            variant={onlyFavorites ? 'default' : 'outline'}
            onClick={() => setOnlyFavorites((v) => !v)}
          >
            <Star className={cn('h-4 w-4', onlyFavorites && 'fill-current')} /> Favoritas
          </Button>

          <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
            {(['day', 'month', 'year'] as GroupGranularity[]).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={cn(
                  'rounded-md px-2.5 py-1 font-medium transition-colors',
                  granularity === g ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'
                )}
              >
                {g === 'day' ? 'Días' : g === 'month' ? 'Meses' : 'Años'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Fecha desde"
              className="h-8 rounded-lg border border-input bg-card px-2 text-xs"
            />
            <span className="text-muted-foreground">–</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Fecha hasta"
              className="h-8 rounded-lg border border-input bg-card px-2 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div key={n} className="aspect-square animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={mediaType === 'video' ? <Film className="h-7 w-7" /> : <ImageIcon className="h-7 w-7" />}
          title={`No hay ${mediaType === 'video' ? 'videos' : 'fotografías'} todavía`}
          description="Sube tus imágenes o videos desde el botón Subir para verlos organizados cronológicamente con miniaturas y metadatos EXIF."
        />
      ) : (
        <div className="space-y-8">
          {grouped.map(([groupLabel, entries]) => (
            <section key={groupLabel}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-foreground">
                  {groupLabel.charAt(0).toUpperCase() + groupLabel.slice(1)}
                </h2>
                <Badge variant="secondary">{entries.length}</Badge>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {entries.map(({ item, flatIndex }) => {
                  const selected = selectedIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      onClick={() => setLightboxIdx(flatIndex)}
                      className={cn(
                        'group relative aspect-square cursor-pointer overflow-hidden rounded-xl bg-muted shadow-sm transition-all',
                        selected && 'ring-3 ring-primary'
                      )}
                    >
                      <SmartThumbnail
                        file={item}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />

                      {/* Hover gradient */}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent p-2 opacity-0 transition-opacity group-hover:opacity-100">
                        <p className="truncate text-[11px] font-medium text-white">{item.customName}</p>
                        <p className="text-[10px] text-slate-300">{formatBytes(item.sizeBytes)}</p>
                      </div>

                      {/* Selection button */}
                      <button
                        type="button"
                        onClick={(e) => toggleSelect(item.id, e)}
                        aria-label={`Seleccionar ${item.customName}`}
                        className={cn(
                          'absolute left-2 top-2 rounded-full p-1 transition-opacity',
                          selected
                            ? 'bg-primary text-white opacity-100'
                            : 'bg-black/40 text-white opacity-0 group-hover:opacity-100'
                        )}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                      </button>

                      {/* Favorite badge */}
                      {item.isFavorite && (
                        <Star className="absolute right-2 top-2 h-4 w-4 fill-amber-400 text-amber-400 drop-shadow" />
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Lightbox */}
      <PhotoLightbox
        items={items}
        currentIndex={lightboxIdx}
        onChangeIndex={setLightboxIdx}
        onClose={() => setLightboxIdx(null)}
        onToggleFavorite={handleToggleFavorite}
      />

      {/* Add to Album Modal */}
      <Modal
        open={albumModalOpen}
        onClose={() => setAlbumModalOpen(false)}
        title="Añadir a un álbum virtual"
        description="Selecciona un álbum existente o crea uno nuevo sin duplicar archivos en Telegram."
      >
        <form onSubmit={handleAddToAlbum} className="space-y-4">
          {(albumsData?.albums?.length || 0) > 0 && (
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">Álbum existente</label>
              <select
                value={targetAlbumId}
                onChange={(e) => {
                  setTargetAlbumId(e.target.value);
                  if (e.target.value) setNewAlbumName('');
                }}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="">Selecciona un álbum...</option>
                {(albumsData?.albums || []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.itemCount} elementos)
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              {(albumsData?.albums?.length || 0) > 0 ? 'O crea un nuevo álbum' : 'Nombre del nuevo álbum'}
            </label>
            <Input
              value={newAlbumName}
              onChange={(e) => {
                setNewAlbumName(e.target.value);
                if (e.target.value) setTargetAlbumId('');
              }}
              placeholder="Ej. Vacaciones 2026"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAlbumModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!targetAlbumId && !newAlbumName.trim()}>
              {newAlbumName.trim() ? 'Crear álbum y añadir' : 'Añadir'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
