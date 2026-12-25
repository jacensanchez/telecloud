import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  HardDrive,
  Image as ImageIcon,
  Film,
  Music,
  Images,
  FileText,
  Clock,
  Star,
  Trash2,
  Settings,
  Search,
  Upload,
  FolderPlus,
  FolderUp,
  Bell,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  Wifi,
  WifiOff,
  FlaskConical,
  Cloud,
  Tag as TagIcon,
  Plus,
  Keyboard,
  Share2,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTransfers } from '@/context/TransferContext';
import { useI18n } from '@/i18n';
import { apiRequest } from '@/lib/api';
import { ActivityEvent, DashboardData, TagItem, TelegramStatus } from '@/types/api';
import { cn, formatBytes, formatDate } from '@/lib/utils';
import { Button, Input, Modal } from '@/components/ui/primitives';
import { TransferDrawer } from '@/components/transfers/TransferDrawer';
import { AudioPlayerBar } from '@/components/media/AudioPlayerBar';

export function AppLayout() {
  const { user, resolvedTheme, setTheme, logout } = useAuth();
  const { enqueueFiles, compressPhotos, setCompressPhotos } = useTransfers();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [rememberCompression, setRememberCompression] = useState(true);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newAlbumOpen, setNewAlbumOpen] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [newAlbumDesc, setNewAlbumDesc] = useState('');
  const [newTagOpen, setNewTagOpen] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#0284c7');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Global keyboard shortcuts: '/' focuses search, '?' opens shortcuts cheat-sheet
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (inEditable) return;

      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { data: tagsData } = useQuery({
    queryKey: ['tags'],
    queryFn: () => apiRequest<{ tags: TagItem[] }>('/tags'),
    staleTime: 20_000,
  });

  const { data: tgStatus } = useQuery({
    queryKey: ['telegram-status'],
    queryFn: () => apiRequest<TelegramStatus>('/telegram/status'),
    staleTime: 30_000,
  });

  const { data: dashboard } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiRequest<DashboardData>('/dashboard'),
    staleTime: 20_000,
  });

  const { data: activity } = useQuery({
    queryKey: ['activity'],
    queryFn: () => apiRequest<{ events: ActivityEvent[] }>('/activity'),
    enabled: notificationsOpen,
  });

  const currentFolderId = location.pathname.startsWith('/drive/')
    ? location.pathname.replace('/drive/', '')
    : null;

  const navItems = [
    { to: '/', label: t.nav.dashboard, icon: LayoutDashboard, end: true },
    { to: '/drive', label: t.nav.drive, icon: HardDrive },
    { to: '/photos', label: t.nav.photos, icon: ImageIcon },
    { to: '/videos', label: t.nav.videos, icon: Film },
    { to: '/audio', label: t.nav.audio, icon: Music },
    { to: '/albums', label: t.nav.albums, icon: Images },
    { to: '/documents', label: t.nav.documents, icon: FileText },
    { to: '/recent', label: t.nav.recent, icon: Clock },
    { to: '/favorites', label: t.nav.favorites, icon: Star },
    { to: '/shared', label: t.nav.shared, icon: Share2 },
    { to: '/trash', label: t.nav.trash, icon: Trash2 },
    { to: '/settings', label: t.nav.settings, icon: Settings },
  ];

  const handleCreateAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAlbumName.trim()) return;
    const res = await apiRequest<{ album: { id: string } }>('/albums', {
      method: 'POST',
      body: JSON.stringify({ name: newAlbumName.trim(), description: newAlbumDesc.trim() || null }),
    });
    setNewAlbumName('');
    setNewAlbumDesc('');
    setNewAlbumOpen(false);
    queryClient.invalidateQueries({ queryKey: ['albums'] });
    if (res.album?.id) {
      navigate(`/albums/${res.album.id}`);
    }
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    await apiRequest('/tags', {
      method: 'POST',
      body: JSON.stringify({ name: newTagName.trim(), color: newTagColor }),
    });
    setNewTagName('');
    setNewTagOpen(false);
    queryClient.invalidateQueries({ queryKey: ['tags'] });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q) {
      navigate(`/drive?search=${encodeURIComponent(q)}`);
    } else {
      navigate('/drive');
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    await apiRequest('/folders', {
      method: 'POST',
      body: JSON.stringify({ name: newFolderName.trim(), parentId: currentFolderId }),
    });
    setNewFolderName('');
    setNewFolderOpen(false);
    queryClient.invalidateQueries({ queryKey: ['folders'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className="flex items-center justify-between px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-md shadow-sky-500/20">
            <Cloud className="h-5 w-5" />
          </div>
          <div>
            <span className="text-base font-bold tracking-tight text-foreground">{t.brand}</span>
            <p className="text-[11px] text-muted-foreground">Nube Personal</p>
          </div>
        </div>
        <button
          type="button"
          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Cerrar menú"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Upload Button */}
      <div className="px-4 pb-3">
        <Button
          className="w-full justify-center gap-2 rounded-xl py-5 shadow-md shadow-primary/15"
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload className="h-4 w-4" />
          <span>Subir archivos</span>
        </Button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-1" aria-label="Navegación principal">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}

        {/* Tags section */}
        <div className="mt-4 border-t border-border/70 pt-3">
          <div className="mb-1.5 flex items-center justify-between px-3">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <TagIcon className="h-3 w-3" /> {t.nav.tags}
            </span>
            <button
              type="button"
              onClick={() => setNewTagOpen(true)}
              aria-label="Nueva etiqueta"
              title="Crear etiqueta"
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          {!tagsData?.tags?.length ? (
            <p className="px-3 py-1 text-[11px] text-muted-foreground">
              Sin etiquetas aún
            </p>
          ) : (
            <div className="space-y-0.5">
              {tagsData.tags.map((tag) => (
                <NavLink
                  key={tag.id}
                  to={`/tags/${tag.id}`}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center justify-between rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                      isActive
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    )
                  }
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: tag.color || '#0284c7' }}
                    />
                    <span className="truncate">{tag.name}</span>
                  </span>
                  <span className="text-[11px] opacity-70">{tag.fileCount ?? 0}</span>
                </NavLink>
              ))}
            </div>
          )}
        </div>
      </nav>

      {/* Honest Tracked Storage Footer */}
      <div className="border-t border-border p-4">
        <div className="rounded-xl bg-muted/60 p-3 text-xs">
          <div className="flex items-center justify-between font-medium text-foreground">
            <span>Espacio registrado</span>
            <span>{formatBytes(dashboard?.stats.totalTrackedBytes || 0)}</span>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {dashboard?.stats.totalFiles || 0} archivos · {dashboard?.stats.folders || 0} carpetas
          </p>
          <div className="mt-2.5 flex items-center gap-1.5 border-t border-border/70 pt-2 text-[11px]">
            {tgStatus?.connected && !tgStatus.isSimulated ? (
              <>
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="truncate text-emerald-600 dark:text-emerald-400">
                  Telegram MTProto activo
                </span>
              </>
            ) : (
              <>
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                <span className="truncate text-amber-600 dark:text-amber-400">
                  Almacenamiento simulado
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Hidden native inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) enqueueFiles(e.target.files, currentFolderId);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        // @ts-expect-error webkitdirectory is supported in Chromium/Firefox/Edge
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          if (e.target.files) enqueueFiles(e.target.files, currentFolderId);
          e.target.value = '';
        }}
      />

      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-border bg-card lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="h-full w-64 bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-card/85 px-4 backdrop-blur-md lg:px-6">
          <div className="flex flex-1 items-center gap-3">
            <button
              type="button"
              className="rounded-lg p-2 text-muted-foreground hover:bg-muted lg:hidden"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú"
            >
              <Menu className="h-5 w-5" />
            </button>

            <form onSubmit={handleSearchSubmit} className="relative w-full max-w-xl">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`${t.topbar.searchPlaceholder} (pulsa /)`}
                className="h-10 rounded-xl bg-muted/50 pl-9 pr-4"
                aria-label="Buscador global"
              />
            </form>
          </div>

          <div className="flex items-center gap-2">
            {/* Telegram status pill */}
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className={cn(
                'hidden items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors sm:inline-flex',
                tgStatus?.connected && !tgStatus.isSimulated
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400'
              )}
              title="Ver estado de conexión con Telegram"
            >
              {tgStatus?.connected && !tgStatus.isSimulated ? (
                <>
                  <Wifi className="h-3.5 w-3.5" />
                  <span>{t.telegram.connected}</span>
                </>
              ) : tgStatus?.isSimulated ? (
                <>
                  <FlaskConical className="h-3.5 w-3.5" />
                  <span>{t.telegram.simulated}</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5" />
                  <span>{t.telegram.disconnected}</span>
                </>
              )}
            </button>

            {/* Upload Dropdown */}
            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setUploadMenuOpen((v) => !v)}
                className="gap-1.5"
              >
                <Upload className="h-4 w-4" />
                <span className="hidden sm:inline">{t.topbar.upload}</span>
              </Button>
              {uploadMenuOpen && (
                <div
                  className="absolute right-0 mt-2 w-64 rounded-xl border border-border bg-card p-2 shadow-xl"
                  onMouseLeave={() => setUploadMenuOpen(false)}
                >
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-muted"
                    onClick={() => {
                      setUploadMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                  >
                    <Upload className="h-4 w-4 text-primary" />
                    <span>{t.topbar.uploadFiles}</span>
                  </button>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-muted"
                    onClick={() => {
                      setUploadMenuOpen(false);
                      folderInputRef.current?.click();
                    }}
                  >
                    <FolderUp className="h-4 w-4 text-sky-500" />
                    <span>{t.topbar.uploadFolder}</span>
                  </button>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-muted"
                    onClick={() => {
                      setUploadMenuOpen(false);
                      setNewFolderOpen(true);
                    }}
                  >
                    <FolderPlus className="h-4 w-4 text-amber-500" />
                    <span>{t.topbar.newFolder}</span>
                  </button>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-muted"
                    onClick={() => {
                      setUploadMenuOpen(false);
                      setNewAlbumOpen(true);
                    }}
                  >
                    <Images className="h-4 w-4 text-indigo-500" />
                    <span>Nuevo álbum</span>
                  </button>

                  {/* Quick Photo Compression Toggle */}
                  <div className="mt-1.5 space-y-1.5 border-t border-border pt-2 px-2 pb-1 text-xs">
                    <label className="flex cursor-pointer items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-foreground">Comprimir fotos</p>
                        <p className="text-[10px] text-muted-foreground">
                          {compressPhotos ? 'Optimizar antes de subir' : 'Calidad original sin comprimir'}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={compressPhotos}
                        onChange={(e) => setCompressPhotos(e.target.checked, rememberCompression)}
                        className="h-4 w-4 accent-primary"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={rememberCompression}
                        onChange={(e) => {
                          setRememberCompression(e.target.checked);
                          if (e.target.checked) setCompressPhotos(compressPhotos, true);
                        }}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      <span>Recordar esta preferencia</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Notifications */}
            <div className="relative">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setNotificationsOpen((v) => !v)}
                aria-label={t.topbar.notifications}
              >
                <Bell className="h-4 w-4" />
              </Button>
              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-border bg-card p-4 shadow-2xl">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-semibold">Centro de actividad</h3>
                    <button
                      type="button"
                      onClick={() => setNotificationsOpen(false)}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Cerrar
                    </button>
                  </div>
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {!activity?.events?.length && (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        Sin eventos recientes.
                      </p>
                    )}
                    {activity?.events?.slice(0, 12).map((ev) => (
                      <div key={ev.id} className="rounded-lg bg-muted/50 px-3 py-2 text-xs">
                        <p className="font-medium text-foreground">{ev.action}</p>
                        <p className="text-[11px] text-muted-foreground">{formatDate(ev.createdAt)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Keyboard shortcuts help */}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Atajos de teclado"
              title="Atajos de teclado (?)"
              className="hidden sm:inline-flex"
            >
              <Keyboard className="h-4 w-4" />
            </Button>

            {/* Theme toggle */}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              aria-label="Cambiar tema visual"
              title={resolvedTheme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            >
              {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            {/* User profile menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-xs font-bold text-white shadow-sm"
                aria-label="Perfil de usuario"
              >
                {user?.name?.slice(0, 2).toUpperCase() || 'TC'}
              </button>
              {profileMenuOpen && (
                <div
                  className="absolute right-0 mt-2 w-56 rounded-xl border border-border bg-card p-2 shadow-xl"
                  onMouseLeave={() => setProfileMenuOpen(false)}
                >
                  <div className="border-b border-border px-3 py-2">
                    <p className="truncate text-sm font-semibold text-foreground">{user?.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
                  </div>
                  <button
                    type="button"
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-muted"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      navigate('/settings');
                    }}
                  >
                    <Settings className="h-4 w-4" /> Configuración
                  </button>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-destructive hover:bg-destructive/10"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      void logout();
                    }}
                  >
                    <LogOut className="h-4 w-4" /> {t.topbar.logout}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <Outlet />
        </main>

        {/* Persistent Mini Audio Player */}
        <AudioPlayerBar />
      </div>

      {/* Transfer Queue Drawer */}
      <TransferDrawer />

      {/* New Folder Modal */}
      <Modal
        open={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        title="Crear carpeta virtual"
        description="Las carpetas virtuales se organizan en tu base de datos sin crear canales adicionales en Telegram."
      >
        <form onSubmit={handleCreateFolder} className="space-y-4">
          <Input
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Ej. Facturas 2026"
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewFolderOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Crear carpeta</Button>
          </div>
        </form>
      </Modal>

      {/* New Album Modal */}
      <Modal
        open={newAlbumOpen}
        onClose={() => setNewAlbumOpen(false)}
        title="Crear álbum virtual"
        description="Agrupa fotos, videos o archivos en colecciones virtuales sin duplicar espacio."
      >
        <form onSubmit={handleCreateAlbum} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Nombre del álbum</label>
            <Input
              autoFocus
              value={newAlbumName}
              onChange={(e) => setNewAlbumName(e.target.value)}
              placeholder="Ej. Vacaciones 2026"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Descripción (opcional)</label>
            <Input
              value={newAlbumDesc}
              onChange={(e) => setNewAlbumDesc(e.target.value)}
              placeholder="Notas o recuerdos"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewAlbumOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Crear álbum</Button>
          </div>
        </form>
      </Modal>

      {/* Keyboard Shortcuts Modal */}
      <Modal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Atajos de teclado y gestos rápidos"
        description="Navega y organiza tus archivos más rápido desde el teclado."
      >
        <div className="space-y-2.5 text-sm">
          {[
            { key: '/', desc: 'Enfocar buscador global' },
            { key: 'Esc', desc: 'Limpiar selección o cerrar visor' },
            { key: 'Supr', desc: 'Enviar archivos seleccionados a la papelera' },
            { key: 'Espacio', desc: 'Reproducir / Pausar el mini-reproductor de audio' },
            { key: '← / →', desc: 'Cambiar de foto/video en pantalla completa' },
            { key: '?', desc: 'Mostrar u ocultar esta ayuda' },
          ].map((item) => (
            <div key={item.key} className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2">
              <span className="text-xs text-foreground">{item.desc}</span>
              <kbd className="rounded-md border border-border bg-card px-2 py-0.5 font-mono text-xs font-semibold">
                {item.key}
              </kbd>
            </div>
          ))}
          <p className="pt-2 text-xs text-muted-foreground">
            Consejo: también puedes <strong>arrastrar cualquier archivo</strong> directamente sobre una carpeta o
            ruta (breadcrumb) para moverlo al instante.
          </p>
        </div>
      </Modal>

      {/* New Tag Modal */}
      <Modal
        open={newTagOpen}
        onClose={() => setNewTagOpen(false)}
        title="Crear etiqueta"
        description="Usa etiquetas de color para clasificar y localizar archivos rápidamente."
      >
        <form onSubmit={handleCreateTag} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Nombre de la etiqueta</label>
            <Input
              autoFocus
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="Ej. Trabajo, Música, Urgente"
              required
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium">Color</label>
            <div className="flex flex-wrap gap-2">
              {['#0284c7', '#4f46e5', '#ec4899', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#64748b'].map(
                (color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setNewTagColor(color)}
                    className={cn(
                      'h-7 w-7 rounded-full transition-transform',
                      newTagColor === color && 'scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-card'
                    )}
                    style={{ backgroundColor: color }}
                    aria-label={`Color ${color}`}
                  />
                )
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewTagOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Crear etiqueta</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
