import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCw,
  UploadCloud,
  X,
  AlertCircle,
  Ban,
} from 'lucide-react';
import { useTransfers } from '@/context/TransferContext';
import { formatBytes, formatEta, formatSpeed } from '@/lib/utils';
import { Button } from '@/components/ui/primitives';

export function TransferDrawer() {
  const { items, drawerOpen, setDrawerOpen, cancelTransfer, retryTransfer, clearCompleted } = useTransfers();

  if (items.length === 0) return null;

  const active = items.filter((i) => i.status === 'uploading' || i.status === 'queued');
  const completed = items.filter((i) => i.status === 'completed');
  const failed = items.filter((i) => i.status === 'failed');

  const totalBytes = items.reduce((sum, i) => sum + i.totalBytes, 0);
  const uploadedBytes = items.reduce((sum, i) => sum + i.uploadedBytes, 0);
  const overallProgress = totalBytes > 0 ? Math.round((uploadedBytes / totalBytes) * 100) : 100;

  return (
    <div className="fixed bottom-4 right-4 z-40 w-[380px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
      <div
        className="flex cursor-pointer items-center justify-between bg-slate-900 px-4 py-3 text-white dark:bg-slate-800"
        onClick={() => setDrawerOpen(!drawerOpen)}
      >
        <div className="flex items-center gap-2.5">
          <UploadCloud className="h-4 w-4 text-sky-400" />
          <div>
            <p className="text-sm font-medium">
              {active.length > 0
                ? `Subiendo ${active.length} archivo${active.length > 1 ? 's' : ''} (${overallProgress}%)`
                : `${completed.length} completado${completed.length !== 1 ? 's' : ''}${
                    failed.length > 0 ? ` · ${failed.length} con error` : ''
                  }`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {drawerOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </div>
      </div>

      {/* Overall progress bar */}
      {active.length > 0 && (
        <div className="h-1 w-full bg-muted">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${overallProgress}%` }}
          />
        </div>
      )}

      {drawerOpen && (
        <div className="max-h-72 overflow-y-auto p-3">
          <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {formatBytes(uploadedBytes)} de {formatBytes(totalBytes)}
            </span>
            {completed.length + failed.length > 0 && (
              <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={clearCompleted}>
                Limpiar finalizados
              </Button>
            )}
          </div>

          <div className="space-y-2">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-border bg-background/60 p-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-foreground" title={item.fileName}>
                    {item.fileName}
                  </span>
                  <div className="flex items-center gap-1">
                    {item.status === 'completed' && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    )}
                    {item.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => retryTransfer(item.id)}
                        title="Reintentar"
                        className="rounded p-1 text-amber-500 hover:bg-muted"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {(item.status === 'uploading' || item.status === 'queued') && (
                      <button
                        type="button"
                        onClick={() => cancelTransfer(item.id)}
                        title="Cancelar"
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {item.status === 'cancelled' && <Ban className="h-3.5 w-3.5 text-muted-foreground" />}
                  </div>
                </div>

                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full transition-all ${
                      item.status === 'failed'
                        ? 'bg-destructive'
                        : item.status === 'completed'
                        ? 'bg-emerald-500'
                        : 'bg-primary'
                    }`}
                    style={{ width: `${item.progress}%` }}
                  />
                </div>

                <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                  {item.status === 'uploading' && (
                    <>
                      <span>
                        {item.progress}% · {formatSpeed(item.speedBps)}
                      </span>
                      <span>Restante: {formatEta(item.etaSeconds)}</span>
                    </>
                  )}
                  {item.status === 'queued' && <span>En cola...</span>}
                  {item.status === 'completed' && (
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {item.deduplicated
                        ? 'Completado (duplicado SHA-256 reutilizado)'
                        : item.compressed
                        ? `Completado (foto comprimida) · ${formatBytes(item.totalBytes)}`
                        : `Completado · ${formatBytes(item.totalBytes)}`}
                    </span>
                  )}
                  {item.status === 'failed' && (
                    <span className="flex items-center gap-1 text-destructive">
                      <AlertCircle className="h-3 w-3 shrink-0" />
                      <span className="truncate">{item.error}</span>
                    </span>
                  )}
                  {item.status === 'cancelled' && <span>Cancelado</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
