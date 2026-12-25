import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiRequest, uploadFileWithProgress } from '@/lib/api';
import { useAuth } from './AuthContext';

export type TransferStatus = 'queued' | 'uploading' | 'completed' | 'failed' | 'cancelled';

export interface TransferItem {
  id: string;
  file: File;
  fileName: string;
  folderId: string | null;
  relativePath?: string;
  compressPhotos?: boolean;
  totalBytes: number;
  uploadedBytes: number;
  progress: number;
  speedBps: number;
  etaSeconds: number;
  status: TransferStatus;
  error?: string;
  deduplicated?: boolean;
  compressed?: boolean;
  retryCount: number;
}

interface TransferContextValue {
  items: TransferItem[];
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  maxConcurrent: number;
  setMaxConcurrent: (n: number) => void;
  compressPhotos: boolean;
  setCompressPhotos: (enabled: boolean, remember?: boolean) => void;
  enqueueFiles: (files: FileList | File[], folderId: string | null, overrideCompress?: boolean) => void;
  cancelTransfer: (id: string) => void;
  retryTransfer: (id: string) => void;
  clearCompleted: () => void;
}

const TransferContext = createContext<TransferContextValue | null>(null);

export function TransferProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [items, setItems] = useState<TransferItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [maxConcurrent, setMaxConcurrent] = useState(3);
  const [compressPhotos, setCompressPhotosState] = useState(false);

  useEffect(() => {
    if (user?.settings) {
      setMaxConcurrent(user.settings.maxConcurrentTransfers || 3);
      setCompressPhotosState(Boolean(user.settings.compressPhotosOnUpload));
    }
  }, [user?.settings?.compressPhotosOnUpload, user?.settings?.maxConcurrentTransfers]);

  const setCompressPhotos = useCallback(
    (enabled: boolean, remember = false) => {
      setCompressPhotosState(enabled);
      if (remember) {
        apiRequest('/settings', {
          method: 'PATCH',
          body: JSON.stringify({ compressPhotosOnUpload: enabled }),
        })
          .then(() => queryClient.invalidateQueries({ queryKey: ['settings'] }))
          .catch(() => undefined);
      }
    },
    [queryClient]
  );

  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const runningIdsRef = useRef<Set<string>>(new Set());

  const updateItem = useCallback((id: string, patch: Partial<TransferItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const runUpload = useCallback(
    async (item: TransferItem) => {
      const controller = new AbortController();
      controllersRef.current.set(item.id, controller);
      runningIdsRef.current.add(item.id);

      const startedAt = Date.now();
      updateItem(item.id, { status: 'uploading', error: undefined, progress: 0 });

      try {
        const res = await uploadFileWithProgress(
          item.file,
          item.folderId,
          item.relativePath,
          {
            signal: controller.signal,
            onProgress: (loaded, total) => {
              const elapsedSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
              const speedBps = loaded / elapsedSec;
              const remaining = Math.max(0, total - loaded);
              const etaSeconds = speedBps > 0 ? remaining / speedBps : 0;
              updateItem(item.id, {
                uploadedBytes: loaded,
                totalBytes: total || item.totalBytes,
                progress: total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 50,
                speedBps,
                etaSeconds,
              });
            },
          },
          { compressPhotos: item.compressPhotos }
        );

        const dedup = Boolean(res.uploaded?.[0]?.deduplicated);
        const compressed = Boolean(res.uploaded?.[0]?.compressed);
        updateItem(item.id, {
          status: 'completed',
          uploadedBytes: item.totalBytes,
          progress: 100,
          etaSeconds: 0,
          deduplicated: dedup,
          compressed,
        });

        queryClient.invalidateQueries({ queryKey: ['files'] });
        queryClient.invalidateQueries({ queryKey: ['folders'] });
        queryClient.invalidateQueries({ queryKey: ['media'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      } catch (err) {
        const msg = (err as Error).message || 'Error en la transferencia';
        const isCancelled = controller.signal.aborted;
        updateItem(item.id, {
          status: isCancelled ? 'cancelled' : 'failed',
          error: isCancelled ? 'Cancelado' : msg,
          speedBps: 0,
          etaSeconds: 0,
        });
      } finally {
        controllersRef.current.delete(item.id);
        runningIdsRef.current.delete(item.id);
      }
    },
    [queryClient, updateItem]
  );

  // Process transfer queue respecting maxConcurrent
  useEffect(() => {
    const activeCount = runningIdsRef.current.size;
    if (activeCount >= maxConcurrent) return;

    const slots = maxConcurrent - activeCount;
    const queued = items.filter((it) => it.status === 'queued' && !runningIdsRef.current.has(it.id));
    for (const nextItem of queued.slice(0, slots)) {
      void runUpload(nextItem);
    }
  }, [items, maxConcurrent, runUpload]);

  const enqueueFiles = useCallback(
    (fileList: FileList | File[], folderId: string | null, overrideCompress?: boolean) => {
      const arr = Array.from(fileList);
      if (arr.length === 0) return;

      const useCompress = overrideCompress !== undefined ? overrideCompress : compressPhotos;

      const newItems: TransferItem[] = arr.map((f) => {
        const withRel = f as File & { webkitRelativePath?: string };
        return {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          file: f,
          fileName: f.name,
          folderId,
          relativePath: withRel.webkitRelativePath || undefined,
          compressPhotos: useCompress,
          totalBytes: f.size,
          uploadedBytes: 0,
          progress: 0,
          speedBps: 0,
          etaSeconds: 0,
          status: 'queued',
          retryCount: 0,
        };
      });

      setItems((prev) => [...newItems, ...prev]);
      setDrawerOpen(true);
    },
    [compressPhotos]
  );

  const cancelTransfer = useCallback(
    (id: string) => {
      const ctrl = controllersRef.current.get(id);
      if (ctrl) {
        ctrl.abort();
      } else {
        updateItem(id, { status: 'cancelled', error: 'Cancelado' });
      }
    },
    [updateItem]
  );

  const retryTransfer = useCallback((id: string) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === id
          ? {
              ...it,
              status: 'queued',
              uploadedBytes: 0,
              progress: 0,
              error: undefined,
              retryCount: it.retryCount + 1,
            }
          : it
      )
    );
  }, []);

  const clearCompleted = useCallback(() => {
    setItems((prev) => prev.filter((it) => it.status === 'queued' || it.status === 'uploading'));
  }, []);

  return (
    <TransferContext.Provider
      value={{
        items,
        drawerOpen,
        setDrawerOpen,
        maxConcurrent,
        setMaxConcurrent,
        compressPhotos,
        setCompressPhotos,
        enqueueFiles,
        cancelTransfer,
        retryTransfer,
        clearCompleted,
      }}
    >
      {children}
    </TransferContext.Provider>
  );
}

export function useTransfers() {
  const ctx = useContext(TransferContext);
  if (!ctx) throw new Error('useTransfers must be used inside TransferProvider');
  return ctx;
}
