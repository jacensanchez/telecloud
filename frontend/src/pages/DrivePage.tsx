import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Folder,
  FolderPlus,
  LayoutGrid,
  List,
  ChevronRight,
  Home,
  Star,
  Download,
  Trash2,
  RotateCcw,
  Copy,
  Pencil,
  FolderInput,
  Info,
  Eye,
  UploadCloud,
  CheckSquare,
  Square,
  Layers,
  MoreVertical,
  Tag as TagIcon,
  FolderKanban,
  Music,
  Image as ImageIcon,
  Images,
  Film,
  FileText,
  File as FileIconGeneric,
  FileArchive,
  Play,
  ListPlus,
  Share2,
} from 'lucide-react';
import {
  apiRequest,
  downloadSelectionZip,
  getFileDownloadUrl,
  getFolderZipUrl,
} from '@/lib/api';
import { AlbumSummary, BreadcrumbItem, FileItem, FolderItem, TagItem } from '@/types/api';
import { useTransfers } from '@/context/TransferContext';
import { useAudioPlayer } from '@/context/AudioPlayerContext';
import { cn, formatBytes, formatDate } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
} from '@/components/ui/primitives';
import { FileCategoryIcon } from '@/components/files/FileIcon';
import { SmartThumbnail } from '@/components/files/SmartThumbnail';
import { FileDetailsDrawer } from '@/components/files/FileDetailsDrawer';
import { PreviewModal } from '@/components/files/PreviewModal';
import { ShareModal, ShareTarget } from '@/components/files/ShareModal';
import { ContextMenu, ContextMenuItem } from '@/components/ui/ContextMenu';

export type DriveMode = 'drive' | 'documents' | 'audio' | 'recent' | 'favorites' | 'trash' | 'tag';

const CATEGORY_META: Record<
  FileItem['category'],
  { label: string; plural: string; badgeClass: string }
> = {
  photo: { label: 'Fotografía', plural: 'Fotografías', badgeClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400' },
  video: { label: 'Video', plural: 'Videos', badgeClass: 'bg-violet-500/15 text-violet-600 dark:text-violet-400' },
  audio: { label: 'Audio', plural: 'Audios', badgeClass: 'bg-pink-500/15 text-pink-600 dark:text-pink-400' },
  document: { label: 'Documento', plural: 'Documentos', badgeClass: 'bg-blue-500/15 text-blue-600 dark:text-blue-400' },
  other: { label: 'Otros', plural: 'Otros', badgeClass: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
};

const TAG_COLORS = ['#0284c7', '#4f46e5', '#ec4899', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

export function DrivePage({ mode = 'drive' }: { mode?: DriveMode }) {
  const { folderId: routeFolderId, tagId: routeTagId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { enqueueFiles } = useTransfers();
  const { playTrack, addToQueue } = useAudioPlayer();

  const search = searchParams.get('search') || '';
  const activeFolderId = mode === 'drive' && !search ? routeFolderId || null : null;

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sortBy, setSortBy] = useState<'name' | 'date' | 'size' | 'type'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [draggingOver, setDraggingOver] = useState(false);
  const [dropTargetFolderId, setDropTargetFolderId] = useState<string | null>(null);
  const [zipBusy, setZipBusy] = useState(false);

  const [detailsFile, setDetailsFile] = useState<FileItem | null>(null);
  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Modals
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renameTarget, setRenameTarget] = useState<{ type: 'file' | 'folder'; id: string; name: string } | null>(null);
  const [moveTarget, setMoveTarget] = useState<{ fileIds: string[]; folderId: string | null } | null>(null);
  const [classifyTarget, setClassifyTarget] = useState<{
    fileIds: string[];
    category: FileItem['category'];
    tagName: string;
    tagColor: string;
  } | null>(null);
  const [albumTarget, setAlbumTarget] = useState<{
    fileIds: string[];
    albumId: string;
    newAlbumName: string;
  } | null>(null);
  const [confirmPermanent, setConfirmPermanent] = useState<{ fileIds: string[]; title: string; message: string } | null>(null);
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null);
  const [contextMenu, setContextMenu] = useState<
    | { x: number; y: number; type: 'file'; file: FileItem }
    | { x: number; y: number; type: 'folder'; folder: FolderItem }
    | null
  >(null);

  const { data: albumsListData } = useQuery({
    queryKey: ['albums'],
    queryFn: () => apiRequest<{ albums: AlbumSummary[] }>('/albums'),
    enabled: Boolean(albumTarget),
  });

  const { data: tagsData } = useQuery({
    queryKey: ['tags'],
    queryFn: () => apiRequest<{ tags: TagItem[] }>('/tags'),
    staleTime: 20_000,
  });

  const activeTagId = mode === 'tag' ? routeTagId || '' : tagFilter;
  const activeTagObj = (tagsData?.tags || []).find((t) => t.id === activeTagId);

  const { data: foldersData } = useQuery({
    queryKey: ['folders', mode, activeFolderId, categoryFilter, activeTagId],
    queryFn: () => {
      if (mode === 'trash') {
        return apiRequest<{ folders: FolderItem[]; breadcrumbs: BreadcrumbItem[] }>('/folders?trash=true');
      }
      if (mode !== 'drive' || search || categoryFilter !== 'all' || Boolean(activeTagId)) {
        return Promise.resolve({ folders: [], breadcrumbs: [] });
      }
      const qp = activeFolderId ? `?parentId=${activeFolderId}` : '?parentId=root';
      return apiRequest<{ folders: FolderItem[]; breadcrumbs: BreadcrumbItem[] }>(`/folders${qp}`);
    },
  });

  const { data: allFoldersData } = useQuery({
    queryKey: ['folders', 'all'],
    queryFn: () => apiRequest<{ folders: FolderItem[] }>('/folders?all=true'),
    enabled: Boolean(moveTarget),
  });

  const { data: filesData, isLoading } = useQuery({
    queryKey: ['files', mode, activeFolderId, search, sortBy, sortDir, categoryFilter, activeTagId],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set('sortBy', sortBy);
      params.set('sortDir', sortDir);
      if (search) params.set('search', search);
      if (mode === 'drive' && !search && categoryFilter === 'all' && !activeTagId) {
        params.set('folderId', activeFolderId || 'root');
      }
      if (mode === 'drive' && categoryFilter !== 'all') {
        params.set('category', categoryFilter);
      }
      if (mode === 'documents') params.set('category', 'document');
      if (mode === 'audio') params.set('category', 'audio');
      if (mode === 'recent') params.set('recent', 'true');
      if (mode === 'favorites') params.set('favorites', 'true');
      if (mode === 'trash') params.set('trash', 'true');
      if (activeTagId) params.set('tagId', activeTagId);
      return apiRequest<{ files: FileItem[]; pagination: { total: number } }>(`/files?${params.toString()}`);
    },
  });

  const { data: duplicatesData } = useQuery({
    queryKey: ['duplicates'],
    queryFn: () =>
      apiRequest<{
        duplicateGroups: Array<{ sha256Hash: string; count: number; sizeBytes: number; files: FileItem[] }>;
      }>('/files/duplicates'),
    enabled: duplicatesOpen,
  });

  const files = filesData?.files || [];
  const folders = foldersData?.folders || [];
  const breadcrumbs = foldersData?.breadcrumbs || [];

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['files'] });
    queryClient.invalidateQueries({ queryKey: ['folders'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['duplicates'] });
    queryClient.invalidateQueries({ queryKey: ['tags'] });
    queryClient.invalidateQueries({ queryKey: ['media'] });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingOver(false);
    setDropTargetFolderId(null);
    if (mode === 'trash') return;
    if (e.dataTransfer.types.includes('application/x-telecloud-files')) return;
    if (e.dataTransfer.files?.length) {
      enqueueFiles(e.dataTransfer.files, activeFolderId);
    }
  };

  const handleFileDragStart = (e: React.DragEvent, fileId: string) => {
    const ids = selectedIds.has(fileId) ? Array.from(selectedIds) : [fileId];
    e.dataTransfer.setData('application/x-telecloud-files', JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleFolderDrop = async (e: React.DragEvent, targetFolderId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetFolderId(null);
    setDraggingOver(false);

    const raw = e.dataTransfer.getData('application/x-telecloud-files');
    if (!raw) return;
    try {
      const fileIds = JSON.parse(raw) as string[];
      if (!Array.isArray(fileIds) || fileIds.length === 0) return;
      await apiRequest('/files/batch', {
        method: 'POST',
        body: JSON.stringify({ action: 'move', fileIds, targetFolderId }),
      });
      setSelectedIds(new Set());
      invalidateAll();
    } catch {
      // ignore invalid drag payload
    }
  };

  const handleOpenFile = (file: FileItem) => {
    if (file.category === 'audio') {
      const audioQueue = files.filter((f) => f.category === 'audio');
      playTrack(file, audioQueue);
      return;
    }
    setPreviewFile(file);
  };

  const handleDownloadSelectedZip = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setZipBusy(true);
    try {
      await downloadSelectionZip(ids, 'telecloud-seleccion');
    } finally {
      setZipBusy(false);
    }
  };

  // Keyboard shortcuts in Drive: Esc clears selection/menus, Delete moves selected files to trash
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (inEditable) return;

      if (e.key === 'Escape') {
        setSelectedIds(new Set());
        setOpenMenuId(null);
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedIds.size > 0 &&
        mode !== 'trash' &&
        !previewFile
      ) {
        e.preventDefault();
        const ids = Array.from(selectedIds);
        apiRequest('/files/batch', {
          method: 'POST',
          body: JSON.stringify({ action: 'trash', fileIds: ids }),
        }).then(() => {
          setSelectedIds(new Set());
          invalidateAll();
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedIds, mode, previewFile]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    await apiRequest('/folders', {
      method: 'POST',
      body: JSON.stringify({ name: newFolderName.trim(), parentId: activeFolderId }),
    });
    setNewFolderName('');
    setNewFolderOpen(false);
    invalidateAll();
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameTarget.name.trim()) return;
    if (renameTarget.type === 'file') {
      await apiRequest(`/files/${renameTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ customName: renameTarget.name.trim() }),
      });
    } else {
      await apiRequest(`/folders/${renameTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: renameTarget.name.trim() }),
      });
    }
    setRenameTarget(null);
    invalidateAll();
  };

  const handleMoveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTarget) return;
    await apiRequest('/files/batch', {
      method: 'POST',
      body: JSON.stringify({
        action: 'move',
        fileIds: moveTarget.fileIds,
        targetFolderId: moveTarget.folderId,
      }),
    });
    setMoveTarget(null);
    setSelectedIds(new Set());
    invalidateAll();
  };

  const handleClassifyAndTagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classifyTarget) return;

    await apiRequest('/files/batch', {
      method: 'POST',
      body: JSON.stringify({
        action: 'classify',
        fileIds: classifyTarget.fileIds,
        category: classifyTarget.category,
      }),
    });

    if (classifyTarget.tagName.trim()) {
      await apiRequest('/files/batch', {
        method: 'POST',
        body: JSON.stringify({
          action: 'add_tag',
          fileIds: classifyTarget.fileIds,
          tagName: classifyTarget.tagName.trim(),
          tagColor: classifyTarget.tagColor,
        }),
      });
    }

    setClassifyTarget(null);
    setSelectedIds(new Set());
    invalidateAll();
  };

  const handleAddToAlbumSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!albumTarget) return;
    let targetId = albumTarget.albumId;
    if (!targetId && albumTarget.newAlbumName.trim()) {
      const created = await apiRequest<{ album: { id: string } }>('/albums', {
        method: 'POST',
        body: JSON.stringify({ name: albumTarget.newAlbumName.trim() }),
      });
      targetId = created.album.id;
    }
    if (!targetId) return;
    await apiRequest(`/albums/${targetId}/files`, {
      method: 'POST',
      body: JSON.stringify({ fileIds: albumTarget.fileIds }),
    });
    setAlbumTarget(null);
    setSelectedIds(new Set());
    queryClient.invalidateQueries({ queryKey: ['albums'] });
  };

  const handleToggleFavorite = async (file: FileItem) => {
    await apiRequest(`/files/${file.id}/favorite`, { method: 'POST' });
    invalidateAll();
    if (detailsFile?.id === file.id) {
      setDetailsFile({ ...file, isFavorite: !file.isFavorite });
    }
  };

  const handleCopyFile = async (file: FileItem) => {
    await apiRequest(`/files/${file.id}/copy`, {
      method: 'POST',
      body: JSON.stringify({ folderId: file.folderId }),
    });
    invalidateAll();
  };

  const handleTrashFile = async (fileId: string) => {
    await apiRequest(`/files/${fileId}`, { method: 'DELETE' });
    if (detailsFile?.id === fileId) setDetailsFile(null);
    invalidateAll();
  };

  const handleRestoreFile = async (fileId: string) => {
    await apiRequest(`/files/${fileId}/restore`, { method: 'POST' });
    invalidateAll();
  };

  const handlePermanentDeleteConfirmed = async () => {
    if (!confirmPermanent) return;
    await apiRequest('/files/batch', {
      method: 'POST',
      body: JSON.stringify({
        action: 'permanent_delete',
        fileIds: confirmPermanent.fileIds,
        confirm: true,
      }),
    });
    setConfirmPermanent(null);
    setSelectedIds(new Set());
    setDetailsFile(null);
    invalidateAll();
  };

  const handleBatchAction = async (action: 'trash' | 'restore' | 'favorite') => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    await apiRequest('/files/batch', {
      method: 'POST',
      body: JSON.stringify({ action, fileIds: ids }),
    });
    setSelectedIds(new Set());
    invalidateAll();
  };

  const pageTitles: Record<DriveMode, string> = {
    drive: search ? `Resultados para "${search}"` : 'Mi unidad',
    documents: 'Documentos',
    audio: 'Audios',
    recent: 'Archivos recientes',
    favorites: 'Favoritos',
    trash: 'Papelera',
    tag: activeTagObj ? `Etiqueta: ${activeTagObj.name}` : 'Archivos por etiqueta',
  };

  const categoryTabs = [
    { id: 'all', label: 'Todos', icon: Layers },
    { id: 'photo', label: 'Fotografías', icon: ImageIcon },
    { id: 'video', label: 'Videos', icon: Film },
    { id: 'audio', label: 'Audios', icon: Music },
    { id: 'document', label: 'Documentos', icon: FileText },
    { id: 'other', label: 'Otros', icon: FileIconGeneric },
  ];

  return (
    <div
      className="relative flex h-full gap-4"
      onDragOver={(e) => {
        if (mode !== 'trash' && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDraggingOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingOver(false);
      }}
      onDrop={handleDrop}
    >
      {/* Drag & Drop Overlay */}
      {draggingOver && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-primary/15 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-primary bg-card px-10 py-8 text-center shadow-2xl">
            <UploadCloud className="mx-auto mb-3 h-12 w-12 text-primary" />
            <p className="text-lg font-semibold text-foreground">Suelta tus archivos aquí</p>
            <p className="text-sm text-muted-foreground">Se subirán a la carpeta actual conservando su calidad original</p>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="min-w-0 flex-1 space-y-5">
        {/* Header & Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              {mode === 'tag' && activeTagObj && (
                <span
                  className="h-3.5 w-3.5 rounded-full"
                  style={{ backgroundColor: activeTagObj.color || '#0284c7' }}
                />
              )}
              <h1 className="text-2xl font-bold tracking-tight text-foreground">{pageTitles[mode]}</h1>
            </div>
            {/* Breadcrumbs */}
            {mode === 'drive' && !search && categoryFilter === 'all' && !activeTagId && (
              <nav className="mt-1 flex flex-wrap items-center gap-1 text-sm text-muted-foreground" aria-label="Ruta">
                <button
                  type="button"
                  onClick={() => navigate('/drive')}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('application/x-telecloud-files')) {
                      e.preventDefault();
                      setDropTargetFolderId('root');
                    }
                  }}
                  onDragLeave={() => setDropTargetFolderId(null)}
                  onDrop={(e) => handleFolderDrop(e, null)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-muted hover:text-foreground',
                    dropTargetFolderId === 'root' && 'bg-primary/15 text-primary ring-2 ring-primary'
                  )}
                >
                  <Home className="h-3.5 w-3.5" /> Mi unidad
                </button>
                {breadcrumbs.map((crumb) => (
                  <React.Fragment key={crumb.id}>
                    <ChevronRight className="h-3.5 w-3.5" />
                    <button
                      type="button"
                      onClick={() => navigate(`/drive/${crumb.id}`)}
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes('application/x-telecloud-files')) {
                          e.preventDefault();
                          setDropTargetFolderId(crumb.id);
                        }
                      }}
                      onDragLeave={() => setDropTargetFolderId(null)}
                      onDrop={(e) => handleFolderDrop(e, crumb.id)}
                      className={cn(
                        'rounded-md px-1.5 py-0.5 hover:bg-muted hover:text-foreground',
                        dropTargetFolderId === crumb.id && 'bg-primary/15 text-primary ring-2 ring-primary'
                      )}
                    >
                      {crumb.name}
                    </button>
                  </React.Fragment>
                ))}
              </nav>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === 'drive' && !search && (
              <>
                <Button variant="outline" size="sm" onClick={() => setDuplicatesOpen(true)}>
                  <Layers className="h-4 w-4" /> Duplicados SHA-256
                </Button>
                <Button variant="outline" size="sm" onClick={() => setNewFolderOpen(true)}>
                  <FolderPlus className="h-4 w-4" /> Nueva carpeta
                </Button>
              </>
            )}

            <select
              value={`${sortBy}:${sortDir}`}
              onChange={(e) => {
                const [by, dir] = e.target.value.split(':') as ['name' | 'date' | 'size' | 'type', 'asc' | 'desc'];
                setSortBy(by);
                setSortDir(dir);
              }}
              aria-label="Ordenar archivos"
              className="h-8 rounded-lg border border-input bg-card px-2.5 text-xs text-foreground"
            >
              <option value="date:desc">Más recientes</option>
              <option value="date:asc">Más antiguos</option>
              <option value="name:asc">Nombre (A–Z)</option>
              <option value="name:desc">Nombre (Z–A)</option>
              <option value="size:desc">Mayor tamaño</option>
              <option value="size:asc">Menor tamaño</option>
              <option value="type:asc">Tipo MIME</option>
            </select>

            <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Vista cuadrícula"
                className={cn(
                  'rounded-md p-1.5 transition-colors',
                  viewMode === 'grid' ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'
                )}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="Vista lista"
                className={cn(
                  'rounded-md p-1.5 transition-colors',
                  viewMode === 'list' ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'
                )}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Category & Tag Quick Filter Bar in Drive */}
        {mode === 'drive' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/70 p-2">
            <div className="flex flex-wrap items-center gap-1">
              {categoryTabs.map((tab) => {
                const Icon = tab.icon;
                const active = categoryFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategoryFilter(tab.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {(tagsData?.tags?.length || 0) > 0 && (
              <div className="flex items-center gap-1.5">
                <TagIcon className="h-3.5 w-3.5 text-muted-foreground" />
                <select
                  value={tagFilter}
                  onChange={(e) => setTagFilter(e.target.value)}
                  aria-label="Filtrar por etiqueta"
                  className="h-8 rounded-lg border border-input bg-card px-2.5 text-xs text-foreground"
                >
                  <option value="">Todas las etiquetas</option>
                  {tagsData!.tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.fileCount ?? 0})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* Multi-select Batch Bar */}
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-sm">
            <span className="font-medium text-foreground">
              {selectedIds.size} elemento{selectedIds.size > 1 ? 's' : ''} seleccionado{selectedIds.size > 1 ? 's' : ''}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {mode !== 'trash' ? (
                <>
                  {selectedIds.size === 1 && (() => {
                    const selectedFile = files.find((f) => selectedIds.has(f.id));
                    if (!selectedFile) return null;
                    return (
                      <Button
                        size="sm"
                        onClick={() =>
                          setShareTarget({
                            resourceType: 'file',
                            id: selectedFile.id,
                            name: selectedFile.customName,
                          })
                        }
                      >
                        <Share2 className="h-3.5 w-3.5" /> Compartir
                      </Button>
                    );
                  })()}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setClassifyTarget({
                        fileIds: Array.from(selectedIds),
                        category: 'document',
                        tagName: '',
                        tagColor: '#0284c7',
                      })
                    }
                  >
                    <TagIcon className="h-3.5 w-3.5" /> Etiquetar / Clasificar
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setAlbumTarget({
                        fileIds: Array.from(selectedIds),
                        albumId: '',
                        newAlbumName: '',
                      })
                    }
                  >
                    <Images className="h-3.5 w-3.5" /> Añadir a álbum
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={zipBusy}
                    onClick={handleDownloadSelectedZip}
                  >
                    <FileArchive className="h-3.5 w-3.5" /> {zipBusy ? 'Generando ZIP...' : 'Descargar ZIP'}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleBatchAction('favorite')}>
                    <Star className="h-3.5 w-3.5" /> Favorito
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setMoveTarget({ fileIds: Array.from(selectedIds), folderId: null })}
                  >
                    <FolderInput className="h-3.5 w-3.5" /> Mover
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => handleBatchAction('trash')}>
                    <Trash2 className="h-3.5 w-3.5" /> Papelera
                  </Button>
                </>
              ) : (
                <>
                  <Button size="sm" variant="outline" onClick={() => handleBatchAction('restore')}>
                    <RotateCcw className="h-3.5 w-3.5" /> Restaurar
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() =>
                      setConfirmPermanent({
                        fileIds: Array.from(selectedIds),
                        title: 'Eliminar archivos definitivamente',
                        message: `¿Confirmas la eliminación definitiva de ${selectedIds.size} archivo(s)? Si no existen otras copias lógicas activas, el objeto remoto también será eliminado.`,
                      })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Eliminar definitivamente
                  </Button>
                </>
              )}
              <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>
                Limpiar
              </Button>
            </div>
          </div>
        )}

        {/* Folders Section */}
        {folders.length > 0 && (
          <div>
            <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Carpetas
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
              {folders.map((folder) => {
                const isDropTarget = dropTargetFolderId === folder.id;
                return (
                <Card
                  key={folder.id}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setContextMenu({ x: e.clientX, y: e.clientY, type: 'folder', folder });
                  }}
                  onDragOver={(e) => {
                    if (mode !== 'trash' && e.dataTransfer.types.includes('application/x-telecloud-files')) {
                      e.preventDefault();
                      setDropTargetFolderId(folder.id);
                    }
                  }}
                  onDragLeave={() => setDropTargetFolderId(null)}
                  onDrop={(e) => handleFolderDrop(e, folder.id)}
                  className={cn(
                    'group flex items-center justify-between gap-2 p-3 transition-all hover:border-primary/40 hover:shadow-md',
                    isDropTarget && 'border-primary bg-primary/10 ring-2 ring-primary'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (mode !== 'trash') navigate(`/drive/${folder.id}`);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                      <Folder className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{folder.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {isDropTarget ? 'Soltar aquí para mover' : `${folder.fileCount ?? 0} archivos`}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1">
                    {mode === 'trash' ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Restaurar carpeta"
                        onClick={async () => {
                          await apiRequest(`/folders/${folder.id}/restore`, { method: 'POST' });
                          invalidateAll();
                        }}
                      >
                        <RotateCcw className="h-4 w-4" />
                      </Button>
                    ) : (
                      <>
                        {(folder.fileCount ?? 0) > 0 && (
                          <a
                            href={getFolderZipUrl(folder.id)}
                            download
                            title="Descargar carpeta como ZIP"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-accent hover:text-accent-foreground"
                          >
                            <FileArchive className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Compartir carpeta"
                          onClick={() =>
                            setShareTarget({ resourceType: 'folder', id: folder.id, name: folder.name })
                          }
                        >
                          <Share2 className="h-3.5 w-3.5 text-primary" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Renombrar carpeta"
                          onClick={() => setRenameTarget({ type: 'folder', id: folder.id, name: folder.name })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Enviar carpeta a papelera"
                          onClick={async () => {
                            await apiRequest(`/folders/${folder.id}`, { method: 'DELETE' });
                            invalidateAll();
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </>
                    )}
                  </div>
                </Card>
                );
              })}
            </div>
          </div>
        )}

        {/* Files Section */}
        <div>
          {(folders.length > 0 || files.length > 0) && (
            <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Archivos ({files.length})
            </h2>
          )}

          {isLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-44 animate-pulse rounded-2xl bg-muted" />
              ))}
            </div>
          ) : files.length === 0 && folders.length === 0 ? (
            <EmptyState
              icon={mode === 'audio' ? <Music className="h-7 w-7" /> : <UploadCloud className="h-7 w-7" />}
              title={
                mode === 'trash'
                  ? 'La papelera está vacía'
                  : mode === 'audio'
                  ? 'No hay archivos de audio todavía'
                  : 'No hay archivos en esta vista'
              }
              description={
                mode === 'trash'
                  ? 'Los archivos que elimines aparecerán aquí para poder restaurarlos o borrarlos definitivamente.'
                  : mode === 'audio'
                  ? 'Sube archivos MP3, WAV, OGG, FLAC o M4A para reproducirlos y organizarlos con etiquetas.'
                  : 'Arrastra archivos o carpetas aquí, o usa el botón Subir en la barra superior.'
              }
            />
          ) : viewMode === 'grid' ? (
            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
              {files.map((file) => {
                const selected = selectedIds.has(file.id);
                const catMeta = CATEGORY_META[file.category] || CATEGORY_META.other;
                return (
                  <Card
                    key={file.id}
                    draggable={mode !== 'trash'}
                    onDragStart={(e) => handleFileDragStart(e, file.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({ x: e.clientX, y: e.clientY, type: 'file', file });
                    }}
                    className={cn(
                      'group relative flex flex-col overflow-hidden transition-all hover:shadow-md',
                      mode !== 'trash' && 'cursor-grab active:cursor-grabbing',
                      selected && 'border-primary ring-2 ring-primary/30'
                    )}
                  >
                    {/* Top overlay actions */}
                    <div className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleSelect(file.id)}
                        aria-label={`Seleccionar ${file.customName}`}
                        className="rounded-md bg-card/85 p-1 text-foreground shadow-sm backdrop-blur-sm hover:bg-card"
                      >
                        {selected ? (
                          <CheckSquare className="h-4 w-4 text-primary" />
                        ) : (
                          <Square className="h-4 w-4 text-muted-foreground" />
                        )}
                      </button>
                    </div>

                    <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1">
                      {mode !== 'trash' && (
                        <button
                          type="button"
                          onClick={() => handleToggleFavorite(file)}
                          aria-label="Marcar como favorito"
                          className="rounded-md bg-card/85 p-1 shadow-sm backdrop-blur-sm hover:bg-card"
                        >
                          <Star
                            className={`h-4 w-4 ${
                              file.isFavorite ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground'
                            }`}
                          />
                        </button>
                      )}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenMenuId(openMenuId === file.id ? null : file.id)}
                          aria-label="Más acciones"
                          className="rounded-md bg-card/85 p-1 shadow-sm backdrop-blur-sm hover:bg-card"
                        >
                          <MoreVertical className="h-4 w-4 text-foreground" />
                        </button>
                        {openMenuId === file.id && (
                          <div
                            className="absolute right-0 mt-1 w-52 rounded-xl border border-border bg-card p-1.5 text-xs shadow-xl"
                            onMouseLeave={() => setOpenMenuId(null)}
                          >
                            {file.category === 'audio' && (
                              <>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-pink-600 hover:bg-muted dark:text-pink-400"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    handleOpenFile(file);
                                  }}
                                >
                                  <Play className="h-3.5 w-3.5" /> Reproducir en barra
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    addToQueue(file);
                                  }}
                                >
                                  <ListPlus className="h-3.5 w-3.5" /> Añadir a cola de audio
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted"
                              onClick={() => {
                                setOpenMenuId(null);
                                setPreviewFile(file);
                              }}
                            >
                              <Eye className="h-3.5 w-3.5" /> Vista previa
                            </button>
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted"
                              onClick={() => {
                                setOpenMenuId(null);
                                setDetailsFile(file);
                              }}
                            >
                              <Info className="h-3.5 w-3.5" /> Propiedades
                            </button>
                            <a
                              href={getFileDownloadUrl(file.id)}
                              download
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted"
                              onClick={() => setOpenMenuId(null)}
                            >
                              <Download className="h-3.5 w-3.5" /> Descargar
                            </a>
                            {mode !== 'trash' ? (
                              <>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-primary hover:bg-muted"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setShareTarget({
                                      resourceType: 'file',
                                      id: file.id,
                                      name: file.customName,
                                    });
                                  }}
                                >
                                  <Share2 className="h-3.5 w-3.5" /> Compartir enlace
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setClassifyTarget({
                                      fileIds: [file.id],
                                      category: file.category,
                                      tagName: '',
                                      tagColor: '#0284c7',
                                    });
                                  }}
                                >
                                  <FolderKanban className="h-3.5 w-3.5" /> Etiquetar y clasificar
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setAlbumTarget({
                                      fileIds: [file.id],
                                      albumId: '',
                                      newAlbumName: '',
                                    });
                                  }}
                                >
                                  <Images className="h-3.5 w-3.5" /> Añadir a álbum
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setRenameTarget({ type: 'file', id: file.id, name: file.customName });
                                  }}
                                >
                                  <Pencil className="h-3.5 w-3.5" /> Renombrar
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setMoveTarget({ fileIds: [file.id], folderId: file.folderId });
                                  }}
                                >
                                  <FolderInput className="h-3.5 w-3.5" /> Mover
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    void handleCopyFile(file);
                                  }}
                                >
                                  <Copy className="h-3.5 w-3.5" /> Hacer copia lógica
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-destructive hover:bg-destructive/10"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    void handleTrashFile(file.id);
                                  }}
                                >
                                  <Trash2 className="h-3.5 w-3.5" /> Enviar a papelera
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-muted"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    void handleRestoreFile(file.id);
                                  }}
                                >
                                  <RotateCcw className="h-3.5 w-3.5" /> Restaurar
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-destructive hover:bg-destructive/10"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setConfirmPermanent({
                                      fileIds: [file.id],
                                      title: 'Eliminar archivo definitivamente',
                                      message: `¿Confirmas eliminar "${file.customName}" de forma permanente? Esta acción no se puede deshacer.`,
                                    });
                                  }}
                                >
                                  <Trash2 className="h-3.5 w-3.5" /> Eliminar definitivamente
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Preview Thumb */}
                    <button
                      type="button"
                      onClick={() => handleOpenFile(file)}
                      className="flex h-36 w-full items-center justify-center overflow-hidden bg-muted/40"
                    >
                      <SmartThumbnail file={file} />
                    </button>

                    {/* Footer info */}
                    <div
                      className="flex cursor-pointer flex-col gap-1.5 p-3"
                      onClick={() => setDetailsFile(file)}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <p className="truncate text-sm font-medium text-foreground" title={file.customName}>
                          {file.customName}
                        </p>
                        <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium', catMeta.badgeClass)}>
                          {catMeta.label}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>{formatBytes(file.sizeBytes)}</span>
                        <span>{formatDate(file.createdAt)}</span>
                      </div>
                      {file.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {file.tags.slice(0, 3).map((t) => (
                            <span
                              key={t.id}
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                              style={{
                                backgroundColor: `${t.color || '#0284c7'}18`,
                                color: t.color || '#0284c7',
                              }}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: t.color || '#0284c7' }}
                              />
                              {t.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                      <th className="w-10 px-4 py-3"></th>
                      <th className="px-4 py-3 font-medium">Nombre</th>
                      <th className="px-4 py-3 font-medium">Categoría</th>
                      <th className="px-4 py-3 font-medium">Etiquetas</th>
                      <th className="px-4 py-3 font-medium">Tamaño</th>
                      <th className="px-4 py-3 font-medium">Fecha</th>
                      <th className="px-4 py-3 text-right font-medium">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {files.map((file) => {
                      const selected = selectedIds.has(file.id);
                      const catMeta = CATEGORY_META[file.category] || CATEGORY_META.other;
                      return (
                        <tr
                          key={file.id}
                          draggable={mode !== 'trash'}
                          onDragStart={(e) => handleFileDragStart(e, file.id)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({ x: e.clientX, y: e.clientY, type: 'file', file });
                          }}
                          className={cn(
                            'transition-colors hover:bg-muted/40',
                            selected && 'bg-primary/5'
                          )}
                        >
                          <td className="px-4 py-2.5">
                            <button type="button" onClick={() => toggleSelect(file.id)}>
                              {selected ? (
                                <CheckSquare className="h-4 w-4 text-primary" />
                              ) : (
                                <Square className="h-4 w-4 text-muted-foreground" />
                              )}
                            </button>
                          </td>
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() => handleOpenFile(file)}
                              className="flex items-center gap-2.5 text-left font-medium text-foreground hover:text-primary"
                            >
                              <FileCategoryIcon category={file.category} extension={file.extension} className="h-4 w-4 shrink-0" />
                              <span className="max-w-xs truncate">{file.customName}</span>
                            </button>
                          </td>
                          <td className="px-4 py-2.5">
                            <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', catMeta.badgeClass)}>
                              {catMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {file.tags.length === 0 ? (
                                <span className="text-xs text-muted-foreground">—</span>
                              ) : (
                                file.tags.map((t) => (
                                  <span
                                    key={t.id}
                                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                                    style={{
                                      backgroundColor: `${t.color || '#0284c7'}18`,
                                      color: t.color || '#0284c7',
                                    }}
                                  >
                                    {t.name}
                                  </span>
                                ))
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatBytes(file.sizeBytes)}</td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatDate(file.createdAt)}</td>
                          <td className="px-4 py-2.5">
                            <div className="flex justify-end gap-1">
                              {mode !== 'trash' && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() =>
                                    setShareTarget({
                                      resourceType: 'file',
                                      id: file.id,
                                      name: file.customName,
                                    })
                                  }
                                  title="Compartir enlace"
                                >
                                  <Share2 className="h-4 w-4 text-primary" />
                                </Button>
                              )}
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() =>
                                  setClassifyTarget({
                                    fileIds: [file.id],
                                    category: file.category,
                                    tagName: '',
                                    tagColor: '#0284c7',
                                  })
                                }
                                title="Etiquetar y clasificar"
                              >
                                <TagIcon className="h-4 w-4" />
                              </Button>
                              <Button size="icon" variant="ghost" onClick={() => setDetailsFile(file)} title="Propiedades">
                                <Info className="h-4 w-4" />
                              </Button>
                              <a
                                href={getFileDownloadUrl(file.id)}
                                download
                                title="Descargar"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-accent hover:text-accent-foreground"
                              >
                                <Download className="h-4 w-4" />
                              </a>
                              {mode !== 'trash' ? (
                                <Button size="icon" variant="ghost" onClick={() => handleTrashFile(file.id)} title="Papelera">
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              ) : (
                                <Button size="icon" variant="ghost" onClick={() => handleRestoreFile(file.id)} title="Restaurar">
                                  <RotateCcw className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Right Properties Drawer */}
      {detailsFile && (
        <FileDetailsDrawer
          file={detailsFile}
          onClose={() => setDetailsFile(null)}
          onPreview={(f) => setPreviewFile(f)}
          onShare={(f) => setShareTarget({ resourceType: 'file', id: f.id, name: f.customName })}
          onUpdated={(updated) => {
            if (updated) setDetailsFile(updated);
            invalidateAll();
          }}
          onToggleFavorite={handleToggleFavorite}
        />
      )}

      {/* Share Modal */}
      <ShareModal target={shareTarget} onClose={() => setShareTarget(null)} />

      {/* Right-click Context Menu (Google Drive style) */}
      <ContextMenu
        position={contextMenu ? { x: contextMenu.x, y: contextMenu.y } : null}
        onClose={() => setContextMenu(null)}
        items={
          contextMenu?.type === 'folder'
            ? (mode === 'trash'
                ? [
                    {
                      label: 'Restaurar carpeta',
                      icon: <RotateCcw className="h-3.5 w-3.5" />,
                      onClick: async () => {
                        await apiRequest(`/folders/${contextMenu.folder.id}/restore`, { method: 'POST' });
                        invalidateAll();
                      },
                    },
                  ]
                : [
                    {
                      label: 'Abrir carpeta',
                      icon: <Folder className="h-3.5 w-3.5" />,
                      onClick: () => navigate(`/drive/${contextMenu.folder.id}`),
                    },
                    {
                      label: 'Compartir carpeta',
                      icon: <Share2 className="h-3.5 w-3.5" />,
                      variant: 'primary',
                      onClick: () =>
                        setShareTarget({
                          resourceType: 'folder',
                          id: contextMenu.folder.id,
                          name: contextMenu.folder.name,
                        }),
                    },
                    ...((contextMenu.folder.fileCount ?? 0) > 0
                      ? [
                          {
                            label: 'Descargar carpeta en ZIP',
                            icon: <FileArchive className="h-3.5 w-3.5" />,
                            onClick: () => {
                              const a = document.createElement('a');
                              a.href = getFolderZipUrl(contextMenu.folder.id);
                              a.download = `${contextMenu.folder.name}.zip`;
                              a.click();
                            },
                          } as ContextMenuItem,
                        ]
                      : []),
                    {
                      label: 'Renombrar carpeta',
                      icon: <Pencil className="h-3.5 w-3.5" />,
                      dividerBefore: true,
                      onClick: () =>
                        setRenameTarget({
                          type: 'folder',
                          id: contextMenu.folder.id,
                          name: contextMenu.folder.name,
                        }),
                    },
                    {
                      label: 'Enviar a papelera',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive',
                      dividerBefore: true,
                      onClick: async () => {
                        await apiRequest(`/folders/${contextMenu.folder.id}`, { method: 'DELETE' });
                        invalidateAll();
                      },
                    },
                  ])
            : contextMenu?.type === 'file'
            ? [
                ...(contextMenu.file.category === 'audio'
                  ? [
                      {
                        label: 'Reproducir en barra',
                        icon: <Play className="h-3.5 w-3.5" />,
                        variant: 'primary' as const,
                        onClick: () => handleOpenFile(contextMenu.file),
                      },
                      {
                        label: 'Añadir a cola de audio',
                        icon: <ListPlus className="h-3.5 w-3.5" />,
                        onClick: () => addToQueue(contextMenu.file),
                      },
                    ]
                  : []),
                {
                  label: 'Vista previa',
                  icon: <Eye className="h-3.5 w-3.5" />,
                  onClick: () => setPreviewFile(contextMenu.file),
                },
                ...(mode !== 'trash'
                  ? [
                      {
                        label: 'Compartir enlace',
                        icon: <Share2 className="h-3.5 w-3.5" />,
                        variant: 'primary' as const,
                        onClick: () =>
                          setShareTarget({
                            resourceType: 'file',
                            id: contextMenu.file.id,
                            name: contextMenu.file.customName,
                          }),
                      },
                    ]
                  : []),
                {
                  label: 'Descargar',
                  icon: <Download className="h-3.5 w-3.5" />,
                  onClick: () => {
                    const a = document.createElement('a');
                    a.href = getFileDownloadUrl(contextMenu.file.id);
                    a.download = contextMenu.file.customName;
                    a.click();
                  },
                },
                ...(mode !== 'trash'
                  ? [
                      {
                        label: contextMenu.file.isFavorite ? 'Quitar de favoritos' : 'Marcar como favorito',
                        icon: <Star className="h-3.5 w-3.5" />,
                        dividerBefore: true,
                        onClick: () => void handleToggleFavorite(contextMenu.file),
                      },
                      {
                        label: 'Etiquetar y clasificar',
                        icon: <FolderKanban className="h-3.5 w-3.5" />,
                        onClick: () =>
                          setClassifyTarget({
                            fileIds: [contextMenu.file.id],
                            category: contextMenu.file.category,
                            tagName: '',
                            tagColor: '#0284c7',
                          }),
                      },
                      {
                        label: 'Añadir a álbum',
                        icon: <Images className="h-3.5 w-3.5" />,
                        onClick: () =>
                          setAlbumTarget({
                            fileIds: [contextMenu.file.id],
                            albumId: '',
                            newAlbumName: '',
                          }),
                      },
                      {
                        label: 'Renombrar',
                        icon: <Pencil className="h-3.5 w-3.5" />,
                        dividerBefore: true,
                        onClick: () =>
                          setRenameTarget({
                            type: 'file',
                            id: contextMenu.file.id,
                            name: contextMenu.file.customName,
                          }),
                      },
                      {
                        label: 'Mover a carpeta',
                        icon: <FolderInput className="h-3.5 w-3.5" />,
                        onClick: () =>
                          setMoveTarget({
                            fileIds: [contextMenu.file.id],
                            folderId: contextMenu.file.folderId,
                          }),
                      },
                      {
                        label: 'Hacer copia lógica',
                        icon: <Copy className="h-3.5 w-3.5" />,
                        onClick: () => void handleCopyFile(contextMenu.file),
                      },
                      {
                        label: 'Propiedades',
                        icon: <Info className="h-3.5 w-3.5" />,
                        onClick: () => setDetailsFile(contextMenu.file),
                      },
                      {
                        label: 'Enviar a papelera',
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        variant: 'destructive' as const,
                        dividerBefore: true,
                        onClick: () => void handleTrashFile(contextMenu.file.id),
                      },
                    ]
                  : [
                      {
                        label: 'Restaurar archivo',
                        icon: <RotateCcw className="h-3.5 w-3.5" />,
                        dividerBefore: true,
                        onClick: () => void handleRestoreFile(contextMenu.file.id),
                      },
                      {
                        label: 'Eliminar definitivamente',
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        variant: 'destructive' as const,
                        onClick: () =>
                          setConfirmPermanent({
                            fileIds: [contextMenu.file.id],
                            title: 'Eliminar archivo definitivamente',
                            message: `¿Confirmas eliminar "${contextMenu.file.customName}" de forma permanente?`,
                          }),
                      },
                    ]),
              ]
            : []
        }
      />

      {/* Preview Modal */}
      <PreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onShare={(f) => setShareTarget({ resourceType: 'file', id: f.id, name: f.customName })}
      />

      {/* New Folder Modal */}
      <Modal open={newFolderOpen} onClose={() => setNewFolderOpen(false)} title="Nueva carpeta virtual">
        <form onSubmit={handleCreateFolder} className="space-y-4">
          <Input
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Nombre de la carpeta"
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewFolderOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Crear</Button>
          </div>
        </form>
      </Modal>

      {/* Rename Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title={`Renombrar ${renameTarget?.type === 'folder' ? 'carpeta' : 'archivo'}`}
        description="El cambio se realiza en tu catálogo sin volver a subir el archivo a Telegram."
      >
        <form onSubmit={handleRenameSubmit} className="space-y-4">
          <Input
            autoFocus
            value={renameTarget?.name || ''}
            onChange={(e) => renameTarget && setRenameTarget({ ...renameTarget, name: e.target.value })}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>
              Cancelar
            </Button>
            <Button type="submit">Guardar nombre</Button>
          </div>
        </form>
      </Modal>

      {/* Move Modal */}
      <Modal
        open={Boolean(moveTarget)}
        onClose={() => setMoveTarget(null)}
        title="Mover archivos"
        description="Selecciona la carpeta virtual de destino."
      >
        <form onSubmit={handleMoveSubmit} className="space-y-4">
          <select
            value={moveTarget?.folderId || ''}
            onChange={(e) =>
              moveTarget && setMoveTarget({ ...moveTarget, folderId: e.target.value || null })
            }
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
          >
            <option value="">Mi unidad (Raíz)</option>
            {(allFoldersData?.folders || []).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMoveTarget(null)}>
              Cancelar
            </Button>
            <Button type="submit">Mover aquí</Button>
          </div>
        </form>
      </Modal>

      {/* Classify & Tag Modal */}
      <Modal
        open={Boolean(classifyTarget)}
        onClose={() => setClassifyTarget(null)}
        title="Etiquetar y clasificar archivos"
        description={`Aplicar clasificación y etiqueta a ${classifyTarget?.fileIds.length || 0} elemento(s).`}
      >
        {classifyTarget && (
          <form onSubmit={handleClassifyAndTagSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-foreground">Categoría</label>
              <div className="grid grid-cols-3 gap-2">
                {(['photo', 'video', 'audio', 'document', 'other'] as FileItem['category'][]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setClassifyTarget({ ...classifyTarget, category: cat })}
                    className={cn(
                      'rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
                      classifyTarget.category === cat
                        ? 'border-primary bg-primary/15 text-primary'
                        : 'border-border bg-card text-muted-foreground hover:bg-muted'
                    )}
                  >
                    {CATEGORY_META[cat].label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-foreground">
                Añadir etiqueta (opcional)
              </label>
              <Input
                value={classifyTarget.tagName}
                onChange={(e) => setClassifyTarget({ ...classifyTarget, tagName: e.target.value })}
                placeholder="Ej. Música, Podcast, Facturas..."
              />
              {(tagsData?.tags?.length || 0) > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {tagsData!.tags.slice(0, 8).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setClassifyTarget({
                          ...classifyTarget,
                          tagName: t.name,
                          tagColor: t.color || '#0284c7',
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[11px] hover:bg-muted"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: t.color || '#0284c7' }}
                      />
                      {t.name}
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-2.5 flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground">Color:</span>
                {TAG_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setClassifyTarget({ ...classifyTarget, tagColor: c })}
                    className={cn(
                      'h-5 w-5 rounded-full',
                      classifyTarget.tagColor === c && 'ring-2 ring-foreground ring-offset-1 ring-offset-card'
                    )}
                    style={{ backgroundColor: c }}
                    aria-label={`Color ${c}`}
                  />
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setClassifyTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit">Aplicar cambios</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Add to Album Modal */}
      <Modal
        open={Boolean(albumTarget)}
        onClose={() => setAlbumTarget(null)}
        title="Añadir a un álbum virtual"
        description={`Agrega ${albumTarget?.fileIds.length || 0} archivo(s) a un álbum existente o crea uno nuevo sin duplicar almacenamiento.`}
      >
        {albumTarget && (
          <form onSubmit={handleAddToAlbumSubmit} className="space-y-4">
            {(albumsListData?.albums?.length || 0) > 0 && (
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">Álbum existente</label>
                <select
                  value={albumTarget.albumId}
                  onChange={(e) =>
                    setAlbumTarget({
                      ...albumTarget,
                      albumId: e.target.value,
                      newAlbumName: e.target.value ? '' : albumTarget.newAlbumName,
                    })
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                >
                  <option value="">Selecciona un álbum...</option>
                  {albumsListData!.albums.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.itemCount} elementos)
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                {(albumsListData?.albums?.length || 0) > 0
                  ? 'O crea un nuevo álbum'
                  : 'Nombre del nuevo álbum'}
              </label>
              <Input
                value={albumTarget.newAlbumName}
                onChange={(e) =>
                  setAlbumTarget({
                    ...albumTarget,
                    newAlbumName: e.target.value,
                    albumId: e.target.value ? '' : albumTarget.albumId,
                  })
                }
                placeholder="Ej. Música favorita, Viaje 2026..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setAlbumTarget(null)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={!albumTarget.albumId && !albumTarget.newAlbumName.trim()}
              >
                {albumTarget.newAlbumName.trim() ? 'Crear álbum y añadir' : 'Añadir'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Duplicates Modal */}
      <Modal
        open={duplicatesOpen}
        onClose={() => setDuplicatesOpen(false)}
        title="Detección de duplicados (SHA-256)"
        description="Archivos con idéntico hash criptográfico SHA-256 en tu biblioteca."
        maxWidth="max-w-2xl"
      >
        <div className="max-h-96 space-y-3 overflow-y-auto">
          {!duplicatesData?.duplicateGroups?.length ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No se detectaron archivos duplicados en tu unidad.
            </p>
          ) : (
            duplicatesData.duplicateGroups.map((group) => (
              <div key={group.sha256Hash} className="rounded-xl border border-border p-3 text-xs">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    SHA-256: {group.sha256Hash.slice(0, 20)}...
                  </span>
                  <Badge variant="warning">
                    {group.count} copias · {formatBytes(group.sizeBytes)}
                  </Badge>
                </div>
                <div className="space-y-1.5">
                  {group.files.map((f) => (
                    <div key={f.id} className="flex items-center justify-between rounded-lg bg-muted/50 px-2.5 py-1.5">
                      <span className="truncate font-medium">{f.customName}</span>
                      <span className="text-[11px] text-muted-foreground">{formatDate(f.createdAt)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>

      {/* Confirm Permanent Delete */}
      <ConfirmDialog
        open={Boolean(confirmPermanent)}
        onClose={() => setConfirmPermanent(null)}
        onConfirm={handlePermanentDeleteConfirmed}
        title={confirmPermanent?.title || 'Confirmar eliminación'}
        message={confirmPermanent?.message || ''}
        confirmLabel="Eliminar definitivamente"
      />
    </div>
  );
}
