import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Send,
  ShieldAlert,
  Wifi,
  FlaskConical,
  RefreshCw,
  Download,
  Upload,
  Trash2,
  CheckCircle2,
  Plus,
  Unlink,
  Sliders,
} from 'lucide-react';
import { API_BASE, apiRequest } from '@/lib/api';
import { SyncJobItem, TelegramStatus, UserSettings } from '@/types/api';
import { useAuth } from '@/context/AuthContext';
import { useTransfers } from '@/context/TransferContext';
import { formatBytes, formatDate } from '@/lib/utils';
import { Badge, Button, Card, ConfirmDialog, Input } from '@/components/ui/primitives';

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { theme, setTheme } = useAuth();
  const { maxConcurrent, setMaxConcurrent, setCompressPhotos } = useTransfers();

  // Telegram linking wizard state
  const [authStep, setAuthStep] = useState<'phone' | 'code' | '2fa'>('phone');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [twoFactorPassword, setTwoFactorPassword] = useState('');
  const [passwordHint, setPasswordHint] = useState('');
  const [newChannelTitle, setNewChannelTitle] = useState('TeleCloud Storage');
  const [tgMessage, setTgMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [tgBusy, setTgBusy] = useState(false);
  const [unlinkConfirmOpen, setUnlinkConfirmOpen] = useState(false);
  const [remoteChannels, setRemoteChannels] = useState<
    Array<{ externalChannelId: string; accessHash: string; title: string }>
  >([]);

  // Sync & Backup feedback
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const { data: tgStatus, refetch: refetchTg } = useQuery({
    queryKey: ['telegram-status'],
    queryFn: () => apiRequest<TelegramStatus>('/telegram/status'),
  });

  const { data: settingsData, refetch: refetchSettings } = useQuery({
    queryKey: ['settings'],
    queryFn: () =>
      apiRequest<{
        settings: UserSettings;
        cache: { thumbnailFiles: number; thumbnailBytes: number; tempBytes: number };
      }>('/settings'),
  });

  const { data: syncJobsData, refetch: refetchSyncJobs } = useQuery({
    queryKey: ['sync-jobs'],
    queryFn: () => apiRequest<{ jobs: SyncJobItem[] }>('/sync/jobs'),
  });

  const handleStartPhoneAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setTgMessage(null);
    setTgBusy(true);
    try {
      await apiRequest('/telegram/auth/start', {
        method: 'POST',
        body: JSON.stringify({ phoneNumber }),
      });
      setAuthStep('code');
      setTgMessage({ type: 'ok', text: 'Código enviado a tu aplicación oficial de Telegram.' });
    } catch (err) {
      setTgMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setTgBusy(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setTgMessage(null);
    setTgBusy(true);
    try {
      const res = await apiRequest<{ connected: boolean; requires2FA: boolean; passwordHint?: string }>(
        '/telegram/auth/verify',
        {
          method: 'POST',
          body: JSON.stringify({ code: phoneCode }),
        }
      );
      setPhoneCode('');
      if (res.requires2FA) {
        setPasswordHint(res.passwordHint || '');
        setAuthStep('2fa');
        setTgMessage({ type: 'ok', text: 'Tu cuenta requiere contraseña de verificación en dos pasos (2FA).' });
      } else {
        setAuthStep('phone');
        setTgMessage({ type: 'ok', text: 'Cuenta de Telegram vinculada correctamente.' });
        refetchTg();
        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      }
    } catch (err) {
      setTgMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setTgBusy(false);
    }
  };

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setTgMessage(null);
    setTgBusy(true);
    try {
      await apiRequest('/telegram/auth/2fa', {
        method: 'POST',
        body: JSON.stringify({ password: twoFactorPassword }),
      });
      setTwoFactorPassword('');
      setAuthStep('phone');
      setTgMessage({ type: 'ok', text: 'Verificación 2FA completada. Cuenta conectada.' });
      refetchTg();
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      setTgMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setTgBusy(false);
    }
  };

  const handleLoadRemoteChannels = async () => {
    setTgBusy(true);
    setTgMessage(null);
    try {
      const res = await apiRequest<{
        channels: Array<{ externalChannelId: string; accessHash: string; title: string }>;
      }>('/telegram/channels/remote');
      setRemoteChannels(res.channels);
    } catch (err) {
      setTgMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setTgBusy(false);
    }
  };

  const handleCreatePrivateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setTgBusy(true);
    setTgMessage(null);
    try {
      await apiRequest('/telegram/channels/create', {
        method: 'POST',
        body: JSON.stringify({ title: newChannelTitle }),
      });
      setTgMessage({ type: 'ok', text: 'Canal privado de almacenamiento creado y activado.' });
      refetchTg();
    } catch (err) {
      setTgMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setTgBusy(false);
    }
  };

  const handleUnlinkTelegram = async () => {
    setTgBusy(true);
    try {
      await apiRequest('/telegram/unlink', {
        method: 'DELETE',
        body: JSON.stringify({ confirm: true }),
      });
      setUnlinkConfirmOpen(false);
      setTgMessage({ type: 'ok', text: 'Cuenta de Telegram desvinculada y sesión cifrada eliminada.' });
      refetchTg();
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } finally {
      setTgBusy(false);
    }
  };

  const handleUpdateSettings = async (patch: Partial<UserSettings>) => {
    if (patch.theme) setTheme(patch.theme);
    if (patch.maxConcurrentTransfers) setMaxConcurrent(patch.maxConcurrentTransfers);
    if (patch.compressPhotosOnUpload !== undefined) {
      setCompressPhotos(patch.compressPhotosOnUpload, false);
    }
    await apiRequest('/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    refetchSettings();
    setFeedback('Preferencias guardadas correctamente.');
  };

  const handleRunSync = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ job: SyncJobItem }>('/sync/run', { method: 'POST' });
      setFeedback(
        `Sincronización completada: ${res.job.scannedCount} escaneados, ${res.job.importedCount} importados, ${res.job.missingRemoteCount} ausentes remotamente.`
      );
      refetchSyncJobs();
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['files'] });
    } catch (err) {
      setFeedback(`Error al sincronizar: ${(err as Error).message}`);
    } finally {
      setSyncing(false);
    }
  };

  const handleClearCache = async () => {
    const res = await apiRequest<{ deletedFiles: number }>('/settings/cache', { method: 'DELETE' });
    setFeedback(`Caché temporal limpiada (${res.deletedFiles} archivos eliminados).`);
    refetchSettings();
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await apiRequest<{
        restoredFolders: number;
        restoredFiles: number;
        restoredAlbums: number;
      }>('/backup/restore', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      setFeedback(
        `Restauración completada: ${res.restoredFolders} carpetas, ${res.restoredFiles} archivos y ${res.restoredAlbums} álbumes conciliados.`
      );
      queryClient.invalidateQueries();
    } catch (err) {
      setFeedback(`No se pudo restaurar la copia de seguridad: ${(err as Error).message}`);
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Configuración</h1>
        <p className="text-sm text-muted-foreground">
          Administra la vinculación con Telegram MTProto, sincronización, preferencias y copias de seguridad.
        </p>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Telegram Integration Card */}
      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <Send className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">Integración con Telegram (MTProto)</h2>
              <p className="text-xs text-muted-foreground">
                Límite por archivo: {formatBytes(tgStatus?.limits.maxFileSizeBytes || 2147483648)} (
                {tgStatus?.account?.isPremium ? 'Telegram Premium' : 'Cuenta estándar'})
              </p>
            </div>
          </div>

          {tgStatus?.connected && !tgStatus.isSimulated ? (
            <Badge variant="success">
              <Wifi className="h-3.5 w-3.5" /> Telegram conectado
            </Badge>
          ) : (
            <Badge variant="warning">
              <FlaskConical className="h-3.5 w-3.5" /> Modo Simulado Local (Desarrollo)
            </Badge>
          )}
        </div>

        {/* Security & E2EE Notice */}
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Aviso importante de privacidad y seguridad</p>
            <p className="mt-0.5 leading-relaxed">
              Los canales privados de Telegram NO ofrecen cifrado de extremo a extremo (E2EE). Las sesiones MTProto se
              cifran localmente con AES-256-GCM en la base de datos y nunca se almacenan códigos de inicio de sesión ni
              contraseñas 2FA.
            </p>
          </div>
        </div>

        {tgMessage && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-sm ${
              tgMessage.type === 'error'
                ? 'border-destructive/30 bg-destructive/10 text-destructive'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {tgMessage.text}
          </div>
        )}

        {!tgStatus?.credentialsConfigured ? (
          <div className="mt-4 rounded-xl border border-border bg-muted/40 p-4 text-sm">
            <p className="font-medium text-foreground">
              Credenciales de Telegram (API_ID / API_HASH) no configuradas en el servidor
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              TeleCloud está operando con el proveedor local simulado para desarrollo y pruebas. Para vincular tu
              cuenta real de Telegram, obtén tu <code>API_ID</code> y <code>API_HASH</code> en{' '}
              <span className="font-mono text-primary">my.telegram.org</span>, agrégalos al archivo <code>.env</code> y
              reinicia el backend (consulta <code>docs/TELEGRAM_SETUP.md</code>).
            </p>
          </div>
        ) : tgStatus.connected && tgStatus.account ? (
          <div className="mt-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-muted/30 p-4 text-sm">
              <div>
                <p className="font-semibold text-foreground">
                  {tgStatus.account.firstName || 'Cuenta'} {tgStatus.account.lastName || ''}{' '}
                  {tgStatus.account.username ? `(@${tgStatus.account.username})` : ''}
                </p>
                <p className="text-xs text-muted-foreground">
                  Teléfono: {tgStatus.account.phoneMasked} · Canal activo:{' '}
                  <strong>{tgStatus.activeChannel?.title || 'Sin seleccionar'}</strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {tgStatus.activeChannel && (
                  <Button size="sm" onClick={handleRunSync} disabled={syncing}>
                    <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                    {syncing ? 'Cargando de Telegram...' : 'Cargar archivos de Telegram'}
                  </Button>
                )}
                <Button variant="destructive" size="sm" onClick={() => setUnlinkConfirmOpen(true)}>
                  <Unlink className="h-4 w-4" /> Desvincular Telegram
                </Button>
              </div>
            </div>

            {/* Channel selection / creation */}
            <div className="grid gap-4 md:grid-cols-2">
              <form onSubmit={handleCreatePrivateChannel} className="space-y-3 rounded-xl border border-border p-4">
                <h3 className="text-sm font-semibold">Crear canal privado de almacenamiento</h3>
                <Input
                  value={newChannelTitle}
                  onChange={(e) => setNewChannelTitle(e.target.value)}
                  placeholder="Nombre del canal privado"
                  required
                />
                <Button type="submit" size="sm" disabled={tgBusy}>
                  <Plus className="h-4 w-4" /> Crear y activar canal
                </Button>
              </form>

              <div className="space-y-3 rounded-xl border border-border p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Seleccionar canal existente</h3>
                  <Button variant="outline" size="sm" onClick={handleLoadRemoteChannels} disabled={tgBusy}>
                    Cargar canales
                  </Button>
                </div>
                <div className="max-h-36 space-y-1.5 overflow-y-auto">
                  {remoteChannels.map((ch) => (
                    <div
                      key={ch.externalChannelId}
                      className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2 text-xs"
                    >
                      <span className="truncate font-medium">{ch.title}</span>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={tgBusy}
                        onClick={async () => {
                          setTgBusy(true);
                          try {
                            const res = await apiRequest<{
                              syncJob?: { scannedCount: number; importedCount: number } | null;
                            }>('/telegram/channels/select', {
                              method: 'POST',
                              body: JSON.stringify(ch),
                            });
                            refetchTg();
                            refetchSyncJobs();
                            queryClient.invalidateQueries({ queryKey: ['files'] });
                            queryClient.invalidateQueries({ queryKey: ['media'] });
                            queryClient.invalidateQueries({ queryKey: ['dashboard'] });
                            const importedInfo = res.syncJob
                              ? ` Se escanearon ${res.syncJob.scannedCount} archivo(s) y se importaron ${res.syncJob.importedCount}.`
                              : '';
                            setTgMessage({
                              type: 'ok',
                              text: `Canal "${ch.title}" seleccionado.${importedInfo}`,
                            });
                          } finally {
                            setTgBusy(false);
                          }
                        }}
                      >
                        Usar
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-5 max-w-md space-y-4">
            {authStep === 'phone' && (
              <form onSubmit={handleStartPhoneAuth} className="space-y-3">
                <label className="block text-xs font-medium text-foreground">
                  Número telefónico de Telegram (formato internacional)
                </label>
                <Input
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="+573001234567"
                  required
                />
                <Button type="submit" disabled={tgBusy}>
                  {tgBusy ? 'Enviando...' : 'Enviar código de inicio de sesión'}
                </Button>
              </form>
            )}

            {authStep === 'code' && (
              <form onSubmit={handleVerifyCode} className="space-y-3">
                <label className="block text-xs font-medium text-foreground">
                  Código recibido en tu app de Telegram
                </label>
                <Input
                  value={phoneCode}
                  onChange={(e) => setPhoneCode(e.target.value)}
                  placeholder="12345"
                  required
                />
                <div className="flex gap-2">
                  <Button type="submit" disabled={tgBusy}>
                    Verificar código
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setAuthStep('phone')}>
                    Volver
                  </Button>
                </div>
              </form>
            )}

            {authStep === '2fa' && (
              <form onSubmit={handleVerify2FA} className="space-y-3">
                <label className="block text-xs font-medium text-foreground">
                  Contraseña de verificación en dos pasos (2FA)
                  {passwordHint ? ` · Pista: ${passwordHint}` : ''}
                </label>
                <Input
                  type="password"
                  value={twoFactorPassword}
                  onChange={(e) => setTwoFactorPassword(e.target.value)}
                  placeholder="Contraseña 2FA (nunca se guarda)"
                  required
                />
                <Button type="submit" disabled={tgBusy}>
                  Completar vinculación
                </Button>
              </form>
            )}
          </div>
        )}
      </Card>

      {/* Visual & Transfer Preferences */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card className="space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <Sliders className="h-5 w-5 text-primary" />
            <h2 className="text-base font-semibold text-foreground">Preferencias de interfaz y transferencias</h2>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Tema visual</label>
            <div className="grid grid-cols-3 gap-2">
              {(['light', 'dark', 'system'] as const).map((m) => (
                <Button
                  key={m}
                  size="sm"
                  variant={theme === m ? 'default' : 'outline'}
                  onClick={() => handleUpdateSettings({ theme: m })}
                >
                  {m === 'light' ? 'Claro' : m === 'dark' ? 'Oscuro' : 'Sistema'}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="font-medium text-muted-foreground">Transferencias simultáneas</span>
              <span className="font-semibold text-foreground">{maxConcurrent}</span>
            </div>
            <input
              type="range"
              min={1}
              max={6}
              value={maxConcurrent}
              onChange={(e) => handleUpdateSettings({ maxConcurrentTransfers: Number(e.target.value) })}
              className="w-full accent-primary"
            />
          </div>

          <label className="flex items-center justify-between rounded-xl border border-border p-3 text-xs">
            <div>
              <p className="font-medium text-foreground">Deduplicación automática SHA-256</p>
              <p className="text-muted-foreground">Reutiliza objetos existentes al subir archivos idénticos</p>
            </div>
            <input
              type="checkbox"
              checked={settingsData?.settings.autoDeduplicate ?? true}
              onChange={(e) => handleUpdateSettings({ autoDeduplicate: e.target.checked })}
              className="h-4 w-4 accent-primary"
            />
          </label>

          <div className="space-y-2.5 rounded-xl border border-border p-3 text-xs">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <div>
                <p className="font-medium text-foreground">Comprimir fotografías antes de subir</p>
                <p className="text-muted-foreground">
                  Preferencia recordada por defecto (también puedes cambiarla manualmente en el botón Subir)
                </p>
              </div>
              <input
                type="checkbox"
                checked={settingsData?.settings.compressPhotosOnUpload ?? false}
                onChange={(e) => handleUpdateSettings({ compressPhotosOnUpload: e.target.checked })}
                className="h-4 w-4 accent-primary"
              />
            </label>
            {(settingsData?.settings.compressPhotosOnUpload ?? false) && (
              <div className="border-t border-border/70 pt-2">
                <div className="mb-1 flex justify-between">
                  <span className="text-muted-foreground">Calidad de compresión</span>
                  <span className="font-semibold text-foreground">
                    {settingsData?.settings.photoCompressionQuality ?? 82}%
                  </span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={95}
                  step={1}
                  value={settingsData?.settings.photoCompressionQuality ?? 82}
                  onChange={(e) =>
                    handleUpdateSettings({ photoCompressionQuality: Number(e.target.value) })
                  }
                  className="w-full accent-primary"
                />
              </div>
            )}
          </div>
        </Card>

        {/* Cache & Backups */}
        <Card className="space-y-4 p-6">
          <h2 className="text-base font-semibold text-foreground">Caché local y copias de seguridad</h2>

          <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Miniaturas en caché</span>
              <span className="font-medium">
                {settingsData?.cache.thumbnailFiles || 0} ({formatBytes(settingsData?.cache.thumbnailBytes || 0)})
              </span>
            </div>
            <div className="mt-1.5 flex justify-between">
              <span className="text-muted-foreground">Archivos temporales</span>
              <span className="font-medium">{formatBytes(settingsData?.cache.tempBytes || 0)}</span>
            </div>
          </div>

          <Button variant="outline" size="sm" onClick={handleClearCache}>
            <Trash2 className="h-4 w-4" /> Limpiar archivos temporales
          </Button>

          <div className="border-t border-border pt-4">
            <p className="mb-2.5 text-xs text-muted-foreground">
              Exporta o restaura tu estructura de carpetas virtuales, álbumes, etiquetas y referencias de Telegram.
            </p>
            <div className="flex flex-wrap gap-2">
              <a
                href={`${API_BASE}/backup/catalog`}
                download
                className="inline-flex h-8 items-center justify-center gap-2 rounded-md border border-input bg-card px-3 text-xs font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <Download className="h-4 w-4" /> Exportar catálogo JSON
              </a>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-input bg-card px-3 py-1.5 text-xs font-medium hover:bg-accent">
                <Upload className="h-4 w-4" /> Restaurar copia JSON
                <input type="file" accept=".json,application/json" className="hidden" onChange={handleRestoreBackup} />
              </label>
            </div>
          </div>
        </Card>
      </div>

      {/* Sync & Reconciliation */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">Sincronización y reconciliación</h2>
            <p className="text-xs text-muted-foreground">
              Escanea el canal de almacenamiento, importa archivos nuevos y marca archivos eliminados externamente sin
              pérdida silenciosa.
            </p>
          </div>
          <Button onClick={handleRunSync} disabled={syncing}>
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Sincronizando...' : 'Ejecutar sincronización'}
          </Button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-2 pr-4 font-medium">Fecha</th>
                <th className="py-2 pr-4 font-medium">Estado</th>
                <th className="py-2 pr-4 font-medium">Escaneados</th>
                <th className="py-2 pr-4 font-medium">Importados</th>
                <th className="py-2 font-medium">Ausentes remotos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {!syncJobsData?.jobs?.length && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-muted-foreground">
                    Aún no se han ejecutado sincronizaciones.
                  </td>
                </tr>
              )}
              {syncJobsData?.jobs?.map((job) => (
                <tr key={job.id}>
                  <td className="py-2.5 pr-4">{formatDate(job.startedAt)}</td>
                  <td className="py-2.5 pr-4">
                    <Badge variant={job.status === 'completed' ? 'success' : 'destructive'}>
                      {job.status === 'completed'
                        ? 'Completado'
                        : job.status === 'running'
                        ? 'En curso'
                        : 'Fallido'}
                    </Badge>
                  </td>
                  <td className="py-2.5 pr-4">{job.scannedCount}</td>
                  <td className="py-2.5 pr-4">{job.importedCount}</td>
                  <td className="py-2.5">{job.missingRemoteCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <ConfirmDialog
        open={unlinkConfirmOpen}
        onClose={() => setUnlinkConfirmOpen(false)}
        onConfirm={handleUnlinkTelegram}
        title="Desvincular cuenta de Telegram"
        message="¿Confirmas que deseas cerrar la sesión MTProto y eliminar la sesión cifrada local? Tus archivos en Telegram no serán borrados."
        confirmLabel="Desvincular cuenta"
      />
    </div>
  );
}
