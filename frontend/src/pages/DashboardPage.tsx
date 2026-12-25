import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Files,
  Image as ImageIcon,
  Film,
  Music,
  FileText,
  Folder,
  HardDrive,
  RefreshCw,
  Wifi,
  FlaskConical,
  ArrowRight,
  UploadCloud,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { DashboardData, FileItem } from '@/types/api';
import { formatBytes, formatDate } from '@/lib/utils';
import { useAudioPlayer } from '@/context/AudioPlayerContext';
import { Badge, Button, Card, EmptyState } from '@/components/ui/primitives';
import { SmartThumbnail } from '@/components/files/SmartThumbnail';
import { PreviewModal } from '@/components/files/PreviewModal';

const CATEGORY_COLORS: Record<string, string> = {
  photo: 'bg-sky-500',
  video: 'bg-violet-500',
  document: 'bg-blue-500',
  audio: 'bg-pink-500',
  other: 'bg-slate-400',
};

export function DashboardPage() {
  const navigate = useNavigate();
  const { playTrack } = useAudioPlayer();
  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiRequest<DashboardData>('/dashboard'),
  });

  if (isLoading || !data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <div key={n} className="h-28 animate-pulse rounded-2xl bg-muted" />
        ))}
      </div>
    );
  }

  const kpis = [
    { label: 'Archivos totales', value: data.stats.totalFiles, icon: Files, color: 'text-primary bg-primary/10', to: '/drive' },
    { label: 'Fotografías', value: data.stats.photos, icon: ImageIcon, color: 'text-sky-600 bg-sky-500/10', to: '/photos' },
    { label: 'Videos', value: data.stats.videos, icon: Film, color: 'text-violet-600 bg-violet-500/10', to: '/videos' },
    { label: 'Audios', value: data.stats.audio, icon: Music, color: 'text-pink-600 bg-pink-500/10', to: '/audio' },
    { label: 'Documentos', value: data.stats.documents, icon: FileText, color: 'text-blue-600 bg-blue-500/10', to: '/documents' },
    { label: 'Carpetas virtuales', value: data.stats.folders, icon: Folder, color: 'text-amber-600 bg-amber-500/10', to: '/drive' },
    {
      label: 'Tamaño registrado',
      value: formatBytes(data.stats.totalTrackedBytes),
      icon: HardDrive,
      color: 'text-emerald-600 bg-emerald-500/10',
      to: '/drive',
    },
  ];

  const totalBytes = Math.max(1, data.stats.totalTrackedBytes);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Panel de inicio</h1>
          <p className="text-sm text-muted-foreground">
            Resumen verificable de los archivos administrados en tu repositorio TeleCloud.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <RefreshCw className="h-4 w-4" /> Actualizar
          </Button>
          <Button size="sm" onClick={() => navigate('/drive')}>
            Ir a Mi unidad <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => navigate(kpi.to)}
              className="rounded-xl border border-border bg-card p-4 text-left text-card-foreground shadow-sm transition-all hover:border-primary/40 hover:shadow-md"
            >
              <div className="flex items-center justify-between">
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${kpi.color}`}>
                  <Icon className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-2xl font-bold text-foreground">{kpi.value}</p>
              <p className="text-xs text-muted-foreground">{kpi.label}</p>
            </button>
          );
        })}
      </div>

      {/* Middle Row: Distribution + Telegram & Sync Status */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Storage Distribution */}
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Distribución del almacenamiento registrado
              </h2>
              <p className="text-xs text-muted-foreground">
                {data.stats.uniqueStorageObjects} objetos físicos únicos · Solo refleja archivos indexados por TeleCloud
              </p>
            </div>
            <span className="text-sm font-bold text-foreground">
              {formatBytes(data.stats.totalTrackedBytes)}
            </span>
          </div>

          {/* Stacked Bar */}
          <div className="mt-4 flex h-3.5 w-full overflow-hidden rounded-full bg-muted">
            {data.distribution.map((item) => {
              const pct = data.stats.totalTrackedBytes > 0 ? (item.bytes / totalBytes) * 100 : 0;
              if (pct <= 0) return null;
              return (
                <div
                  key={item.category}
                  className={`${CATEGORY_COLORS[item.category] || 'bg-slate-400'} transition-all`}
                  style={{ width: `${Math.max(pct, 2)}%` }}
                  title={`${item.label}: ${formatBytes(item.bytes)}`}
                />
              );
            })}
          </div>

          {/* Breakdown list */}
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.distribution.map((item) => (
              <div
                key={item.category}
                className="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  <span className={`h-3 w-3 rounded-full ${CATEGORY_COLORS[item.category]}`} />
                  <div>
                    <p className="text-xs font-semibold text-foreground">{item.label}</p>
                    <p className="text-[11px] text-muted-foreground">{item.count} archivos</p>
                  </div>
                </div>
                <span className="text-xs font-medium text-foreground">{formatBytes(item.bytes)}</span>
              </div>
            ))}
          </div>
        </Card>

        {/* Connection & Sync Card */}
        <Card className="flex flex-col justify-between p-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-foreground">Repositorio remoto</h2>
              {data.telegram.connected && data.telegram.activeProvider === 'telegram' ? (
                <Badge variant="success">
                  <Wifi className="h-3 w-3" /> Conectado
                </Badge>
              ) : (
                <Badge variant="warning">
                  <FlaskConical className="h-3 w-3" /> Modo simulado
                </Badge>
              )}
            </div>

            <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Proveedor activo</span>
                <span className="font-medium text-foreground">
                  {data.telegram.activeProvider === 'telegram' ? 'Telegram MTProto' : 'Local Simulado'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Canal</span>
                <span className="truncate font-medium text-foreground">
                  {data.telegram.activeChannelTitle}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Última sincronización</span>
                <span className="font-medium text-foreground">
                  {data.lastSync ? formatDate(data.lastSync.finishedAt || data.lastSync.startedAt) : 'Pendiente'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Transferencias activas</span>
                <span className="font-medium text-foreground">{data.activeTransfers.length}</span>
              </div>
            </div>

            {!data.telegram.connected && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Actualmente estás operando con el proveedor de desarrollo local simulado. Configura tus
                credenciales de Telegram en Configuración para vincular tu cuenta personal real.
              </p>
            )}
          </div>

          <Button variant="outline" className="mt-4 w-full" onClick={() => navigate('/settings')}>
            Configurar Telegram y sincronización
          </Button>
        </Card>
      </div>

      {/* Recent Files */}
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-foreground">Archivos subidos recientemente</h2>
            <p className="text-xs text-muted-foreground">Acceso rápido a tus últimos documentos y fotos</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/recent')}>
            Ver todos
          </Button>
        </div>

        {data.recentFiles.length === 0 ? (
          <EmptyState
            icon={<UploadCloud className="h-7 w-7" />}
            title="Tu nube está lista para comenzar"
            description="Sube tus primeros archivos, fotografías o carpetas desde el botón superior o arrástralos a Mi unidad."
            action={<Button onClick={() => navigate('/drive')}>Explorar Mi unidad</Button>}
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.recentFiles.map((file) => (
              <button
                key={file.id}
                type="button"
                onClick={() => {
                  if (file.category === 'audio') {
                    const audios = data.recentFiles.filter((f) => f.category === 'audio');
                    playTrack(file, audios);
                  } else {
                    setPreviewFile(file);
                  }
                }}
                className="group flex flex-col overflow-hidden rounded-xl border border-border bg-background text-left transition-all hover:border-primary/40 hover:shadow-md"
              >
                <div className="flex h-32 w-full items-center justify-center overflow-hidden bg-muted/50">
                  <SmartThumbnail file={file} iconClassName="h-10 w-10" />
                </div>
                <div className="p-3">
                  <p className="truncate text-sm font-medium text-foreground">{file.customName}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatBytes(file.sizeBytes)} · {formatDate(file.createdAt)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>

      <PreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
