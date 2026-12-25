import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  X,
  Download,
  Star,
  Tag as TagIcon,
  Plus,
  HardDrive,
  ShieldCheck,
  MapPin,
  Camera,
  Calendar,
  Hash,
  Copy,
  Eye,
  FolderKanban,
  Share2,
} from 'lucide-react';
import { FileItem, TagItem } from '@/types/api';
import { formatBytes, formatDate } from '@/lib/utils';
import { apiRequest, getFileDownloadUrl, getFileThumbnailUrl } from '@/lib/api';
import { Badge, Button, Input } from '@/components/ui/primitives';
import { FileCategoryIcon } from './FileIcon';

const CATEGORY_OPTIONS: Array<{ value: FileItem['category']; label: string }> = [
  { value: 'photo', label: 'Fotografía' },
  { value: 'video', label: 'Video' },
  { value: 'audio', label: 'Audio' },
  { value: 'document', label: 'Documento' },
  { value: 'other', label: 'Otros' },
];

const TAG_COLORS = ['#0284c7', '#4f46e5', '#ec4899', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

export function FileDetailsDrawer({
  file,
  onClose,
  onPreview,
  onShare,
  onUpdated,
  onToggleFavorite,
}: {
  file: FileItem | null;
  onClose: () => void;
  onPreview: (file: FileItem) => void;
  onShare?: (file: FileItem) => void;
  onUpdated: (updatedFile?: FileItem) => void;
  onToggleFavorite: (file: FileItem) => void;
}) {
  const queryClient = useQueryClient();
  const [tagName, setTagName] = useState('');
  const [tagColor, setTagColor] = useState('#0284c7');
  const [addingTag, setAddingTag] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);

  const { data: allTagsData } = useQuery({
    queryKey: ['tags'],
    queryFn: () => apiRequest<{ tags: TagItem[] }>('/tags'),
    enabled: Boolean(file),
  });

  if (!file) return null;

  const assignedTagIds = new Set(file.tags.map((t) => t.id));
  const suggestedTags = (allTagsData?.tags || []).filter((t) => !assignedTagIds.has(t.id));

  const handleCategoryChange = async (category: FileItem['category']) => {
    setSavingCategory(true);
    try {
      const res = await apiRequest<{ file: FileItem }>(`/files/${file.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ category }),
      });
      onUpdated(res.file);
    } finally {
      setSavingCategory(false);
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tagName.trim()) return;
    setAddingTag(true);
    try {
      const res = await apiRequest<{ file: FileItem }>(`/files/${file.id}/tags`, {
        method: 'POST',
        body: JSON.stringify({ name: tagName.trim(), color: tagColor }),
      });
      setTagName('');
      queryClient.invalidateQueries({ queryKey: ['tags'] });
      onUpdated(res.file);
    } finally {
      setAddingTag(false);
    }
  };

  const handleAssignExistingTag = async (tagId: string) => {
    const res = await apiRequest<{ file: FileItem }>(`/files/${file.id}/tags`, {
      method: 'POST',
      body: JSON.stringify({ tagId }),
    });
    queryClient.invalidateQueries({ queryKey: ['tags'] });
    onUpdated(res.file);
  };

  const handleRemoveTag = async (tagId: string) => {
    await apiRequest(`/files/${file.id}/tags/${tagId}`, { method: 'DELETE' });
    queryClient.invalidateQueries({ queryKey: ['tags'] });
    onUpdated({
      ...file,
      tags: file.tags.filter((t) => t.id !== tagId),
    });
  };

  return (
    <aside className="fixed inset-y-0 right-0 z-30 flex w-80 max-w-[90vw] flex-col border-l border-border bg-card shadow-xl lg:static lg:z-0 lg:shadow-none">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h3 className="text-sm font-semibold text-foreground">Propiedades del archivo</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar panel de propiedades"
          className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {/* Preview box */}
        <div className="flex flex-col items-center rounded-xl border border-border bg-muted/40 p-4">
          {file.hasThumbnail ? (
            <img
              src={getFileThumbnailUrl(file.id)}
              alt={file.customName}
              className="max-h-44 rounded-lg object-contain shadow-sm"
            />
          ) : (
            <div className="flex h-24 w-24 items-center justify-center rounded-2xl bg-card shadow-sm">
              <FileCategoryIcon category={file.category} extension={file.extension} className="h-12 w-12" />
            </div>
          )}
          <p className="mt-3 break-all text-center text-sm font-semibold text-foreground">
            {file.customName}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {file.mimeType} · {formatBytes(file.sizeBytes)}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <Button size="sm" onClick={() => onPreview(file)}>
              <Eye className="h-3.5 w-3.5" /> Vista previa
            </Button>
            {onShare && (
              <Button size="sm" variant="outline" onClick={() => onShare(file)}>
                <Share2 className="h-3.5 w-3.5" /> Compartir
              </Button>
            )}
            <a
              href={getFileDownloadUrl(file.id)}
              download
              className="inline-flex h-8 items-center justify-center gap-2 rounded-md border border-input bg-card px-3 text-xs font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <Download className="h-3.5 w-3.5" /> Descargar
            </a>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onToggleFavorite(file)}
              aria-label="Favorito"
            >
              <Star
                className={`h-3.5 w-3.5 ${file.isFavorite ? 'fill-amber-400 text-amber-400' : ''}`}
              />
            </Button>
          </div>
        </div>

        {/* Category Classification */}
        <div>
          <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <FolderKanban className="h-3.5 w-3.5" /> Clasificación (Categoría)
          </h4>
          <select
            value={file.category}
            disabled={savingCategory}
            onChange={(e) => handleCategoryChange(e.target.value as FileItem['category'])}
            aria-label="Categoría del archivo"
            className="h-9 w-full rounded-lg border border-input bg-card px-3 text-xs font-medium text-foreground"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Tags */}
        <div>
          <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <TagIcon className="h-3.5 w-3.5" /> Etiquetas
          </h4>
          <div className="flex flex-wrap gap-1.5">
            {file.tags.length === 0 && (
              <span className="text-xs text-muted-foreground">Sin etiquetas asignadas</span>
            )}
            {file.tags.map((tag) => (
              <span
                key={tag.id}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium"
                style={{
                  borderColor: `${tag.color || '#0284c7'}55`,
                  backgroundColor: `${tag.color || '#0284c7'}18`,
                  color: tag.color || '#0284c7',
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: tag.color || '#0284c7' }}
                />
                <span>{tag.name}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag.id)}
                  className="rounded-full p-0.5 hover:bg-black/10"
                  aria-label={`Quitar etiqueta ${tag.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>

          {suggestedTags.length > 0 && (
            <div className="mt-2.5">
              <p className="mb-1 text-[11px] text-muted-foreground">Añadir etiqueta existente:</p>
              <div className="flex flex-wrap gap-1">
                {suggestedTags.slice(0, 8).map((tag) => (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => handleAssignExistingTag(tag.id)}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] text-foreground transition-colors hover:border-primary/40 hover:bg-muted"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: tag.color || '#0284c7' }}
                    />
                    + {tag.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleAddTag} className="mt-2.5 space-y-2">
            <div className="flex gap-1.5">
              <Input
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
                placeholder="Nueva etiqueta..."
                className="h-8 text-xs"
              />
              <Button type="submit" size="sm" variant="secondary" disabled={addingTag}>
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="flex items-center gap-1.5">
              {TAG_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setTagColor(c)}
                  className={`h-4 w-4 rounded-full ${
                    tagColor === c ? 'ring-2 ring-foreground ring-offset-1 ring-offset-card' : ''
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>
          </form>
        </div>

        {/* Storage & Integrity */}
        <div className="space-y-2.5 text-xs">
          <h4 className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-muted-foreground">
            <HardDrive className="h-3.5 w-3.5" /> Almacenamiento remoto
          </h4>
          <div className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-3">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Proveedor</span>
              <Badge variant={file.storage.providerType === 'telegram' ? 'success' : 'warning'}>
                {file.storage.providerType === 'telegram' ? 'Telegram MTProto' : 'Simulado local'}
              </Badge>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Canal ID</span>
              <span className="font-mono text-[11px]">{file.storage.externalChannelId}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Mensaje ID</span>
              <span className="font-mono text-[11px]">#{file.storage.externalMessageId}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Referencias activas</span>
              <span className="flex items-center gap-1 font-medium">
                <Copy className="h-3 w-3" /> {file.storage.refCount}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Estado sync</span>
              <span className="font-medium capitalize">{file.syncStatus}</span>
            </div>
          </div>
        </div>

        {/* Metadata */}
        <div className="space-y-2 text-xs">
          <h4 className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5" /> Metadatos e integridad
          </h4>
          <div className="space-y-1.5 rounded-xl border border-border p-3">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Nombre original</span>
              <span className="truncate font-medium" title={file.originalName}>
                {file.originalName}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subido</span>
              <span>{formatDate(file.createdAt)}</span>
            </div>
            {file.capturedAt && (
              <div className="flex justify-between">
                <span className="flex items-center gap-1 text-muted-foreground">
                  <Calendar className="h-3 w-3" /> Captura
                </span>
                <span>{formatDate(file.capturedAt)}</span>
              </div>
            )}
            {file.mediaWidth && file.mediaHeight && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Resolución</span>
                <span>
                  {file.mediaWidth} × {file.mediaHeight} px
                </span>
              </div>
            )}
            {file.locationName && (
              <div className="flex justify-between">
                <span className="flex items-center gap-1 text-muted-foreground">
                  <MapPin className="h-3 w-3" /> Ubicación
                </span>
                <span className="font-mono text-[11px]">{file.locationName}</span>
              </div>
            )}
            <div>
              <span className="flex items-center gap-1 text-muted-foreground">
                <Hash className="h-3 w-3" /> SHA-256
              </span>
              <p className="mt-0.5 break-all rounded bg-muted px-2 py-1 font-mono text-[10px]">
                {file.sha256Hash}
              </p>
            </div>
          </div>
        </div>

        {/* EXIF if available */}
        {file.exif && Object.keys(file.exif).length > 0 && (
          <div className="space-y-2 text-xs">
            <h4 className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-muted-foreground">
              <Camera className="h-3.5 w-3.5" /> Datos EXIF
            </h4>
            <div className="space-y-1 rounded-xl border border-border p-3">
              {Object.entries(file.exif).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2">
                  <span className="text-muted-foreground">{k}</span>
                  <span className="truncate font-mono text-[11px]">{String(v)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
