import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Share2,
  Lock,
  Copy,
  Check,
  ExternalLink,
  Ban,
  RotateCcw,
  Trash2,
  Folder,
  Download,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { ShareLinkItem } from '@/types/api';
import { formatDate } from '@/lib/utils';
import { Badge, Button, Card, EmptyState } from '@/components/ui/primitives';
import { FileCategoryIcon } from '@/components/files/FileIcon';
import { buildPublicShareUrl } from '@/components/files/ShareModal';

export function SharedLinksPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'all' | 'active' | 'revoked'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['shares'],
    queryFn: () => apiRequest<{ shares: ShareLinkItem[] }>('/shares'),
  });

  const shares = (data?.shares || []).filter((s) => {
    if (filter === 'active') return s.status === 'active';
    if (filter === 'revoked') return s.status !== 'active';
    return true;
  });

  const handleCopy = async (share: ShareLinkItem) => {
    await navigator.clipboard.writeText(buildPublicShareUrl(share.token));
    setCopiedId(share.id);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  const handleToggleDownload = async (share: ShareLinkItem) => {
    await apiRequest(`/shares/${share.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ allowDownload: !share.allowDownload }),
    });
    queryClient.invalidateQueries({ queryKey: ['shares'] });
  };

  const handleToggleRevoke = async (share: ShareLinkItem) => {
    await apiRequest(`/shares/${share.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ revoked: share.status !== 'revoked' }),
    });
    queryClient.invalidateQueries({ queryKey: ['shares'] });
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/shares/${id}`, { method: 'DELETE' });
    queryClient.invalidateQueries({ queryKey: ['shares'] });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Enlaces compartidos</h1>
          <p className="text-sm text-muted-foreground">
            Administra todos tus archivos y carpetas compartidos, sus códigos de seguridad, caducidad y accesos.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
          {([
            { id: 'all', label: 'Todos' },
            { id: 'active', label: 'Activos' },
            { id: 'revoked', label: 'Inactivos' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                filter === tab.id ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-20 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : shares.length === 0 ? (
        <EmptyState
          icon={<Share2 className="h-7 w-7" />}
          title="No tienes enlaces compartidos"
          description="Haz clic en Compartir en cualquier archivo o carpeta de Mi unidad para crear un enlace protegido con código de seguridad y caducidad."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Elemento</th>
                  <th className="px-4 py-3 font-medium">Seguridad</th>
                  <th className="px-4 py-3 font-medium">Estado</th>
                  <th className="px-4 py-3 font-medium">Aperturas</th>
                  <th className="px-4 py-3 font-medium">Caducidad</th>
                  <th className="px-4 py-3 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shares.map((s) => (
                  <tr key={s.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        {s.resourceType === 'folder' ? (
                          <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                        ) : (
                          <FileCategoryIcon category={s.resourceCategory} className="h-4 w-4 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="max-w-xs truncate font-medium text-foreground">{s.resourceName}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {s.resourceType === 'folder' ? 'Carpeta' : 'Archivo'} · Creado {formatDate(s.createdAt)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {s.hasSecurityCode ? (
                          <Badge variant="default">
                            <Lock className="h-3 w-3" /> Con código
                          </Badge>
                        ) : (
                          <Badge variant="outline">Sin código</Badge>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleDownload(s)}
                          title="Clic para alternar permiso de descarga"
                        >
                          <Badge variant={s.allowDownload ? 'secondary' : 'warning'}>
                            <Download className="h-3 w-3" /> {s.allowDownload ? 'Descarga sí' : 'Solo lectura'}
                          </Badge>
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3">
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
                          : 'Límite'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {s.accessCount}
                      {s.maxAccessCount ? ` / ${s.maxAccessCount}` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {s.expiresAt ? formatDate(s.expiresAt) : 'Sin caducidad'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => handleCopy(s)} title="Copiar enlace">
                          {copiedId === s.id ? (
                            <Check className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                        </Button>
                        <a
                          href={buildPublicShareUrl(s.token)}
                          target="_blank"
                          rel="noreferrer"
                          title="Abrir enlace"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-accent"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => handleToggleRevoke(s)}
                          title={s.status === 'revoked' ? 'Reactivar' : 'Revocar acceso'}
                        >
                          {s.status === 'revoked' ? (
                            <RotateCcw className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <Ban className="h-4 w-4 text-amber-500" />
                          )}
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => handleDelete(s.id)} title="Eliminar">
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
