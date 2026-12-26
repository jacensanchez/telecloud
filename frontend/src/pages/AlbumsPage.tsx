import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Images,
  Plus,
  ArrowLeft,
  Trash2,
  X,
  Pencil,
  CheckCircle2,
  ImagePlus,
  Sparkles,
  FileArchive,
} from 'lucide-react';
import { apiRequest, getAlbumZipUrl, getFileThumbnailUrl } from '@/lib/api';
import { AlbumDetail, AlbumSummary, FileItem } from '@/types/api';
import { useAudioPlayer } from '@/context/AudioPlayerContext';
import { cn, formatBytes } from '@/lib/utils';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Input, Modal } from '@/components/ui/primitives';
import { PhotoLightbox } from '@/components/media/PhotoLightbox';
import { SmartThumbnail } from '@/components/files/SmartThumbnail';
import { PreviewModal } from '@/components/files/PreviewModal';
import { ShareModal, ShareTarget } from '@/components/files/ShareModal';

export function AlbumsPage() {
  const { albumId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { playTrack } = useAudioPlayer();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerFilter, setPickerFilter] = useState<'media' | 'all'>('media');
  const [pickerSelected, setPickerSelected] = useState<Set<string>>(new Set());
  const [addingFiles, setAddingFiles] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AlbumSummary | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null);

  const { data: albumsData, isLoading } = useQuery({
    queryKey: ['albums'],
    queryFn: () => apiRequest<{ albums: AlbumSummary[] }>('/albums'),
    enabled: !albumId,
  });

  const { data: detailData, isLoading: loadingDetail } = useQuery({
    queryKey: ['album', albumId],
    queryFn: () => apiRequest<{ album: AlbumDetail }>(`/albums/${albumId}`),
    enabled: Boolean(albumId),
  });

  const { data: libraryFilesData, isLoading: loadingLibrary } = useQuery({
    queryKey: ['album-picker-files', pickerFilter],
    queryFn: () => {
      if (pickerFilter === 'media') {
        return apiRequest<{ items: FileItem[] }>('/files/media?type=all').then((r) => ({ files: r.items }));
      }
      return apiRequest<{ files: FileItem[] }>('/files?limit=200');
    },
    enabled: pickerOpen,
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await apiRequest<{ album: { id: string } }>('/albums', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim(), description: description.trim() || null }),
    });
    setName('');
    setDescription('');
    setCreateOpen(false);
    queryClient.invalidateQueries({ queryKey: ['albums'] });
    if (res.album?.id) {
      navigate(`/albums/${res.album.id}`);
    }
  };

  const handleEditAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!albumId || !editName.trim()) return;
    await apiRequest(`/albums/${albumId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: editName.trim(), description: editDescription.trim() || null }),
    });
    setEditOpen(false);
    queryClient.invalidateQueries({ queryKey: ['album', albumId] });
    queryClient.invalidateQueries({ queryKey: ['albums'] });
  };

  const handleSetCover = async (fileId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!albumId) return;
    await apiRequest(`/albums/${albumId}`, {
      method: 'PATCH',
      body: JSON.stringify({ coverFileId: fileId }),
    });
    queryClient.invalidateQueries({ queryKey: ['album', albumId] });
    queryClient.invalidateQueries({ queryKey: ['albums'] });
  };

  const handleAddPickedFiles = async () => {
    if (!albumId || pickerSelected.size === 0) return;
    setAddingFiles(true);
    try {
      await apiRequest(`/albums/${albumId}/files`, {
        method: 'POST',
        body: JSON.stringify({ fileIds: Array.from(pickerSelected) }),
      });
      setPickerSelected(new Set());
      setPickerOpen(false);
      queryClient.invalidateQueries({ queryKey: ['album', albumId] });
      queryClient.invalidateQueries({ queryKey: ['albums'] });
    } finally {
      setAddingFiles(false);
    }
  };

  const handleDeleteAlbum = async () => {
    if (!deleteTarget) return;
    await apiRequest(`/albums/${deleteTarget.id}`, { method: 'DELETE' });
    setDeleteTarget(null);
    queryClient.invalidateQueries({ queryKey: ['albums'] });
  };

  const handleRemoveFromAlbum = async (fileId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!albumId) return;
    await apiRequest(`/albums/${albumId}/files/${fileId}`, { method: 'DELETE' });
    queryClient.invalidateQueries({ queryKey: ['album', albumId] });
    queryClient.invalidateQueries({ queryKey: ['albums'] });
  };

  const handleToggleFavorite = async (file: FileItem) => {
    await apiRequest(`/files/${file.id}/favorite`, { method: 'POST' });
    queryClient.invalidateQueries({ queryKey: ['album', albumId] });
  };

  if (albumId) {
    const album = detailData?.album;
    const existingIds = new Set((album?.files || []).map((f) => f.id));
    const availableLibraryFiles = (libraryFilesData?.files || []).filter((f) => !existingIds.has(f.id));
    const mediaItemsForLightbox = (album?.files || []).filter(
      (f) => f.category === 'photo' || f.category === 'video'
    );

    const handleOpenItem = (file: FileItem) => {
      if (file.category === 'audio') {
        const albumAudios = (album?.files || []).filter((f) => f.category === 'audio');
        playTrack(file, albumAudios);
        return;
      }
      if (file.category === 'photo' || file.category === 'video') {
        const idx = mediaItemsForLightbox.findIndex((m) => m.id === file.id);
        if (idx >= 0) {
          setLightboxIdx(idx);
          return;
        }
      }
      setPreviewFile(file);
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="icon" onClick={() => navigate('/albums')} aria-label="Volver">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <h1 className="text-2xl font-bold text-foreground">{album?.name || 'Álbum'}</h1>
              {album?.description && <p className="text-sm text-muted-foreground">{album.description}</p>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(album?.files?.length || 0) > 0 && (
              <a
                href={getAlbumZipUrl(albumId)}
                download
                className="inline-flex h-8 items-center justify-center gap-2 rounded-md border border-input bg-card px-3 text-xs font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <FileArchive className="h-4 w-4" /> Descargar ZIP
              </a>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditName(album?.name || '');
                setEditDescription(album?.description || '');
                setEditOpen(true);
              }}
            >
              <Pencil className="h-4 w-4" /> Editar álbum
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setPickerSelected(new Set());
                setPickerOpen(true);
              }}
            >
              <ImagePlus className="h-4 w-4" /> Añadir archivos
            </Button>
          </div>
        </div>

        {loadingDetail ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="aspect-square animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
        ) : !album?.files.length ? (
          <EmptyState
            icon={<Images className="h-7 w-7" />}
            title="Este álbum aún está vacío"
            description="Añade fotografías, videos, audios o documentos desde tu biblioteca sin duplicar archivos físicos."
            action={
              <Button onClick={() => setPickerOpen(true)}>
                <ImagePlus className="h-4 w-4" /> Añadir archivos al álbum
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {album.files.map((file) => {
              const isCover = album.coverFileId === file.id;
              return (
                <div
                  key={file.id}
                  onClick={() => handleOpenItem(file)}
                  className="group relative aspect-square cursor-pointer overflow-hidden rounded-xl border border-border bg-muted shadow-sm"
                >
                  <SmartThumbnail file={file} iconClassName="h-10 w-10" />

                  {isCover && (
                    <Badge
                      variant="default"
                      className="absolute left-2 top-2 bg-primary/90 text-[10px] text-white"
                    >
                      Portada
                    </Badge>
                  )}

                  <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    {!isCover && file.hasThumbnail && (
                      <button
                        type="button"
                        onClick={(e) => handleSetCover(file.id, e)}
                        title="Usar como portada del álbum"
                        className="rounded-full bg-black/65 p-1.5 text-white hover:bg-primary"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleRemoveFromAlbum(file.id, e)}
                      title="Quitar del álbum (no elimina el archivo)"
                      className="rounded-full bg-black/65 p-1.5 text-white hover:bg-destructive"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-2 opacity-0 transition-opacity group-hover:opacity-100">
                    <p className="truncate text-[11px] font-medium text-white">{file.customName}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <PhotoLightbox
          items={mediaItemsForLightbox}
          currentIndex={lightboxIdx}
          onChangeIndex={setLightboxIdx}
          onClose={() => setLightboxIdx(null)}
          onToggleFavorite={handleToggleFavorite}
          onShare={(f) => setShareTarget({ resourceType: 'file', id: f.id, name: f.customName })}
        />

        <PreviewModal
          file={previewFile}
          onClose={() => setPreviewFile(null)}
          onShare={(f) => setShareTarget({ resourceType: 'file', id: f.id, name: f.customName })}
        />

        <ShareModal target={shareTarget} onClose={() => setShareTarget(null)} />

        {/* Edit Album Modal */}
        <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Editar álbum">
          <form onSubmit={handleEditAlbum} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium">Nombre del álbum</label>
              <Input
                autoFocus
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Descripción</label>
              <Input
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                placeholder="Descripción opcional"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit">Guardar cambios</Button>
            </div>
          </form>
        </Modal>

        {/* Pick Files from Library Modal */}
        <Modal
          open={pickerOpen}
          onClose={() => setPickerOpen(false)}
          title="Añadir archivos al álbum"
          description="Selecciona elementos de tu biblioteca para incluirlos en este álbum virtual."
          maxWidth="max-w-3xl"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPickerFilter('media')}
                  className={cn(
                    'rounded-md px-3 py-1.5 font-medium transition-colors',
                    pickerFilter === 'media' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                  )}
                >
                  Fotos y videos
                </button>
                <button
                  type="button"
                  onClick={() => setPickerFilter('all')}
                  className={cn(
                    'rounded-md px-3 py-1.5 font-medium transition-colors',
                    pickerFilter === 'all' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                  )}
                >
                  Todos los archivos
                </button>
              </div>
              <span className="text-xs text-muted-foreground">
                {pickerSelected.size} seleccionado{pickerSelected.size !== 1 ? 's' : ''}
              </span>
            </div>

            <div className="max-h-96 overflow-y-auto pr-1">
              {loadingLibrary ? (
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="aspect-square animate-pulse rounded-xl bg-muted" />
                  ))}
                </div>
              ) : availableLibraryFiles.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  No hay archivos disponibles para añadir (todos ya están en este álbum o tu biblioteca está vacía).
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                  {availableLibraryFiles.map((f) => {
                    const checked = pickerSelected.has(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          setPickerSelected((prev) => {
                            const next = new Set(prev);
                            if (next.has(f.id)) next.delete(f.id);
                            else next.add(f.id);
                            return next;
                          })
                        }
                        className={cn(
                          'group relative flex flex-col overflow-hidden rounded-xl border text-left transition-all',
                          checked ? 'border-primary ring-2 ring-primary/30' : 'border-border hover:border-primary/40'
                        )}
                      >
                        <div className="flex h-24 w-full items-center justify-center overflow-hidden bg-muted/50">
                          <SmartThumbnail file={f} iconClassName="h-8 w-8" />
                        </div>
                        <div className="p-2">
                          <p className="truncate text-xs font-medium text-foreground">{f.customName}</p>
                          <p className="text-[10px] text-muted-foreground">{formatBytes(f.sizeBytes)}</p>
                        </div>
                        {checked && (
                          <div className="absolute right-1.5 top-1.5 rounded-full bg-primary p-0.5 text-white shadow">
                            <CheckCircle2 className="h-4 w-4" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button type="button" variant="outline" onClick={() => setPickerOpen(false)}>
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={pickerSelected.size === 0 || addingFiles}
                onClick={handleAddPickedFiles}
              >
                {addingFiles
                  ? 'Añadiendo...'
                  : `Añadir ${pickerSelected.size > 0 ? `(${pickerSelected.size})` : ''}`}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  const albums = albumsData?.albums || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Álbumes virtuales</h1>
          <p className="text-sm text-muted-foreground">
            Crea y organiza colecciones de fotografías, videos o archivos sin duplicar el almacenamiento físico.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" /> Nuevo álbum
        </Button>
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-52 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : albums.length === 0 ? (
        <EmptyState
          icon={<Images className="h-7 w-7" />}
          title="Aún no tienes álbumes"
          description="Crea tu primer álbum para organizar viajes, música, eventos o colecciones sin ocupar espacio adicional."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> Crear álbum
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {albums.map((album) => (
            <Card
              key={album.id}
              className="group overflow-hidden transition-all hover:border-primary/40 hover:shadow-md"
            >
              <button
                type="button"
                onClick={() => navigate(`/albums/${album.id}`)}
                className="block w-full text-left"
              >
                <div className="flex h-40 w-full items-center justify-center overflow-hidden bg-muted/60">
                  {album.coverFileId ? (
                    <img
                      src={getFileThumbnailUrl(album.coverFileId)}
                      alt={album.name}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <Images className="h-12 w-12 text-muted-foreground/40" />
                  )}
                </div>
              </button>
              <div className="flex items-center justify-between p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{album.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {album.itemCount} elemento{album.itemCount !== 1 ? 's' : ''}
                  </p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => setDeleteTarget(album)}
                  title="Eliminar álbum"
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Crear álbum virtual">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Nombre del álbum</label>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Vacaciones 2026"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Descripción (opcional)</label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notas o recuerdos del álbum"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Crear álbum</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteAlbum}
        title="Eliminar álbum"
        message={`¿Deseas eliminar el álbum "${deleteTarget?.name}"? Los archivos originales permanecerán intactos en tu unidad.`}
        confirmLabel="Eliminar álbum"
      />
    </div>
  );
}
