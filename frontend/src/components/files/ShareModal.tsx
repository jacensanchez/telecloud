import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Share2,
  Lock,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  Ban,
  RotateCcw,
  Download,
  Clock,
  Eye,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { ShareLinkItem } from '@/types/api';
import { formatDate } from '@/lib/utils';
import { Badge, Button, Input, Modal } from '@/components/ui/primitives';

export interface ShareTarget {
  resourceType: 'file' | 'folder';
  id: string;
  name: string;
}

function generateSecurityPin(): string {
  const arr = new Uint32Array(2);
  crypto.getRandomValues(arr);
  const p1 = String(arr[0] % 1000).padStart(3, '0');
  const p2 = String(arr[1] % 1000).padStart(3, '0');
  return `${p1}-${p2}`;
}

export function buildPublicShareUrl(token: string): string {
  return `${window.location.origin}/s/${token}`;
}

export function ShareModal({
  target,
  onClose,
}: {
  target: ShareTarget | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();

  const [requireCode, setRequireCode] = useState(true);
  const [securityCode, setSecurityCode] = useState(() => generateSecurityPin());
  const [expiresInHours, setExpiresInHours] = useState<string>('168'); // 7 days default
  const [maxAccessCount, setMaxAccessCount] = useState<string>('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [justCreated, setJustCreated] = useState<{ url: string; code: string | null } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const { data: existingData, refetch } = useQuery({
    queryKey: ['shares', target?.resourceType, target?.id],
    queryFn: () => {
      if (!target) return Promise.resolve({ shares: [] as ShareLinkItem[] });
      const qp = target.resourceType === 'file' ? `fileId=${target.id}` : `folderId=${target.id}`;
      return apiRequest<{ shares: ShareLinkItem[] }>(`/shares?${qp}`);
    },
    enabled: Boolean(target),
  });

  if (!target) return null;

  const copyText = async (text: string, key: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (requireCode && securityCode.trim().length < 4) {
      setError('El código de seguridad debe tener al menos 4 caracteres.');
      return;
    }

    setCreating(true);
    try {
      const res = await apiRequest<{ share: ShareLinkItem }>('/shares', {
        method: 'POST',
        body: JSON.stringify({
          resourceType: target.resourceType,
          fileId: target.resourceType === 'file' ? target.id : undefined,
          folderId: target.resourceType === 'folder' ? target.id : undefined,
          title: target.name,
          securityCode: requireCode ? securityCode.trim() : null,
          allowDownload,
          expiresInHours: expiresInHours ? Number(expiresInHours) : null,
          maxAccessCount: maxAccessCount ? Number(maxAccessCount) : null,
        }),
      });

      const url = buildPublicShareUrl(res.share.token);
      setJustCreated({ url, code: requireCode ? securityCode.trim() : null });
      setSecurityCode(generateSecurityPin());
      refetch();
      queryClient.invalidateQueries({ queryKey: ['shares'] });
    } catch (err) {
      setError((err as Error).message || 'No se pudo crear el enlace compartido.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleRevoke = async (share: ShareLinkItem) => {
    await apiRequest(`/shares/${share.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ revoked: share.status !== 'revoked' }),
    });
    refetch();
    queryClient.invalidateQueries({ queryKey: ['shares'] });
  };

  const handleDelete = async (shareId: string) => {
    await apiRequest(`/shares/${shareId}`, { method: 'DELETE' });
    refetch();
    queryClient.invalidateQueries({ queryKey: ['shares'] });
  };

  const shares = existingData?.shares || [];

  return (
    <Modal
      open={Boolean(target)}
      onClose={() => {
        setJustCreated(null);
        setError('');
        onClose();
      }}
      title={`Compartir ${target.resourceType === 'folder' ? 'carpeta' : 'archivo'}`}
      description={target.name}
      maxWidth="max-w-xl"
    >
      <div className="max-h-[78vh] space-y-5 overflow-y-auto pr-1">
        {/* Newly created link highlight */}
        {justCreated && (
          <div className="space-y-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              <span>¡Enlace seguro creado!</span>
            </div>

            <div className="flex items-center gap-2">
              <Input readOnly value={justCreated.url} className="font-mono text-xs" />
              <Button
                type="button"
                size="sm"
                onClick={() => copyText(justCreated.url, 'new-url')}
              >
                {copiedKey === 'new-url' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedKey === 'new-url' ? 'Copiado' : 'Copiar'}
              </Button>
            </div>

            {justCreated.code && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-card px-3 py-2 text-xs">
                <div>
                  <span className="text-muted-foreground">Código de seguridad (guárdalo ahora): </span>
                  <span className="font-mono text-sm font-bold text-foreground">{justCreated.code}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    copyText(
                      `Te comparto "${target.name}" en TeleCloud:\nEnlace: ${justCreated.url}\nCódigo de seguridad: ${justCreated.code}`,
                      'new-both'
                    )
                  }
                >
                  {copiedKey === 'new-both' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'new-both' ? 'Copiado' : 'Copiar enlace + código'}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Create Share Form */}
        <form onSubmit={handleCreate} className="space-y-4 rounded-2xl border border-border bg-muted/25 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Share2 className="h-4 w-4 text-primary" />
            <span>Crear nuevo enlace con opciones de seguridad</span>
          </div>

          {error && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          {/* Security Code Toggle */}
          <div className="space-y-2.5 rounded-xl border border-border bg-card p-3">
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-primary" />
                <div>
                  <p className="font-semibold text-foreground">Requerir código de seguridad para abrir</p>
                  <p className="text-muted-foreground">
                    Quien abra el enlace deberá ingresar este código (almacenado con hash bcrypt)
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={requireCode}
                onChange={(e) => setRequireCode(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
            </label>

            {requireCode && (
              <div className="flex items-center gap-2 pt-1">
                <Input
                  value={securityCode}
                  onChange={(e) => setSecurityCode(e.target.value)}
                  placeholder="Ej. 482-915 o clave personalizada"
                  className="font-mono text-sm"
                  minLength={4}
                  required
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSecurityCode(generateSecurityPin())}
                  title="Generar nuevo código aleatorio"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Generar
                </Button>
              </div>
            )}
          </div>

          {/* Expiration & Max views */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Clock className="h-3.5 w-3.5 text-muted-foreground" /> Caducidad del enlace
              </label>
              <select
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                <option value="1">1 hora</option>
                <option value="24">24 horas (1 día)</option>
                <option value="168">7 días</option>
                <option value="720">30 días</option>
                <option value="">Sin caducidad</option>
              </select>
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Eye className="h-3.5 w-3.5 text-muted-foreground" /> Límite de aperturas
              </label>
              <select
                value={maxAccessCount}
                onChange={(e) => setMaxAccessCount(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                <option value="">Ilimitado</option>
                <option value="1">1 sola apertura (un solo uso)</option>
                <option value="5">Hasta 5 aperturas</option>
                <option value="20">Hasta 20 aperturas</option>
                <option value="100">Hasta 100 aperturas</option>
              </select>
            </div>
          </div>

          {/* Allow Download Toggle */}
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border bg-card p-3 text-xs">
            <div className="flex items-center gap-2">
              <Download className="h-4 w-4 text-sky-500" />
              <div>
                <p className="font-semibold text-foreground">Permitir descarga</p>
                <p className="text-muted-foreground">
                  Si se desactiva, el invitado solo podrá previsualizar el contenido en pantalla
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={allowDownload}
              onChange={(e) => setAllowDownload(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </label>

          <div className="flex justify-end">
            <Button type="submit" disabled={creating}>
              <Share2 className="h-4 w-4" />
              {creating ? 'Generando enlace...' : 'Crear enlace compartido'}
            </Button>
          </div>
        </form>

        {/* Existing Share Links */}
        {shares.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Enlaces existentes ({shares.length})
            </h3>
            {shares.map((s) => {
              const url = buildPublicShareUrl(s.token);
              return (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={
                          s.status === 'active'
                            ? 'success'
                            : s.status === 'revoked'
                            ? 'destructive'
                            : 'warning'
                        }
                      >
                        {s.status === 'active'
                          ? 'Activo'
                          : s.status === 'revoked'
                          ? 'Revocado'
                          : s.status === 'expired'
                          ? 'Expirado'
                          : 'Límite alcanzado'}
                      </Badge>
                      {s.hasSecurityCode && (
                        <Badge variant="default">
                          <Lock className="h-3 w-3" /> Con código
                        </Badge>
                      )}
                      <Badge variant="secondary">
                        {s.allowDownload ? 'Descarga permitida' : 'Solo lectura'}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Aperturas: <strong>{s.accessCount}</strong>
                      {s.maxAccessCount ? ` / ${s.maxAccessCount}` : ''} ·{' '}
                      {s.expiresAt ? `Expira: ${formatDate(s.expiresAt)}` : 'Sin caducidad'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Copiar enlace"
                      onClick={() => copyText(url, s.id)}
                    >
                      {copiedKey === s.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      title="Abrir enlace en nueva pestaña"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-accent"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title={s.status === 'revoked' ? 'Reactivar enlace' : 'Revocar acceso'}
                      onClick={() => handleToggleRevoke(s)}
                    >
                      {s.status === 'revoked' ? (
                        <RotateCcw className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Ban className="h-3.5 w-3.5 text-amber-500" />
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Eliminar enlace"
                      onClick={() => handleDelete(s.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
