import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { FileItem } from '@/types/api';
import { getFileStreamUrl, getFileThumbnailUrl, uploadGeneratedThumbnail } from '@/lib/api';
import { FileCategoryIcon } from './FileIcon';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// Avoid duplicate client generation for the same file within a session
const generatedCache = new Map<string, string>();
const inFlight = new Set<string>();

async function generateVideoThumbnail(fileId: string): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.crossOrigin = 'use-credentials';
    video.src = getFileStreamUrl(fileId);

    const cleanup = () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 12000);

    video.onloadeddata = () => {
      try {
        video.currentTime = Math.min(1, (video.duration || 2) / 3);
      } catch {
        video.currentTime = 0;
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timer);
      try {
        const w = video.videoWidth || 480;
        const h = video.videoHeight || 270;
        const scale = Math.min(1, 480 / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          resolve(null);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            cleanup();
            if (!blob) {
              resolve(null);
              return;
            }
            const url = URL.createObjectURL(blob);
            generatedCache.set(fileId, url);
            uploadGeneratedThumbnail(fileId, blob).catch(() => undefined);
            resolve(url);
          },
          'image/webp',
          0.8
        );
      } catch {
        cleanup();
        resolve(null);
      }
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };
  });
}

async function generatePdfThumbnail(fileId: string): Promise<string | null> {
  try {
    const loadingTask = pdfjsLib.getDocument({
      url: getFileStreamUrl(fileId),
      withCredentials: true,
    });
    const pdf = await loadingTask.promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 0.7 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    await page.render({ canvasContext: ctx, viewport }).promise;
    await pdf.destroy();

    return await new Promise<string | null>((resolve) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(null);
            return;
          }
          const url = URL.createObjectURL(blob);
          generatedCache.set(fileId, url);
          uploadGeneratedThumbnail(fileId, blob).catch(() => undefined);
          resolve(url);
        },
        'image/webp',
        0.82
      );
    });
  } catch {
    return null;
  }
}

export function SmartThumbnail({
  file,
  className = 'h-full w-full object-cover transition-transform duration-300 group-hover:scale-105',
  iconClassName = 'h-12 w-12',
}: {
  file: FileItem;
  className?: string;
  iconClassName?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [localThumbUrl, setLocalThumbUrl] = useState<string | null>(
    () => generatedCache.get(file.id) || null
  );
  const [thumbFailed, setThumbFailed] = useState(false);
  const [streamFailed, setStreamFailed] = useState(false);

  const isVideo = file.category === 'video';
  const isPhoto = file.category === 'photo';
  const isPdf = file.extension.toLowerCase() === 'pdf' || file.mimeType === 'application/pdf';
  const needsClientThumb = !file.hasThumbnail && !localThumbUrl && (isVideo || isPdf);

  useEffect(() => {
    setThumbFailed(false);
    setStreamFailed(false);
  }, [file.id]);

  useEffect(() => {
    if (!needsClientThumb || !containerRef.current) return;
    if (inFlight.has(file.id)) return;

    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        observer.disconnect();

        if (inFlight.has(file.id)) return;
        inFlight.add(file.id);

        const task = isVideo ? generateVideoThumbnail(file.id) : generatePdfThumbnail(file.id);
        task
          .then((url) => {
            if (!cancelled && url) setLocalThumbUrl(url);
          })
          .finally(() => {
            inFlight.delete(file.id);
          });
      },
      { rootMargin: '120px' }
    );

    observer.observe(containerRef.current);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [file.id, isVideo, needsClientThumb]);

  const usingThumbEndpoint = (file.hasThumbnail || isPhoto) && !thumbFailed;
  const thumbSrc = usingThumbEndpoint
    ? getFileThumbnailUrl(file.id)
    : localThumbUrl || (isPhoto && !streamFailed ? getFileStreamUrl(file.id) : null);

  return (
    <div ref={containerRef} className="relative flex h-full w-full items-center justify-center overflow-hidden">
      {thumbSrc ? (
        <>
          <img
            src={thumbSrc}
            alt={file.customName}
            loading="lazy"
            onError={() => {
              if (usingThumbEndpoint) setThumbFailed(true);
              else setStreamFailed(true);
            }}
            className={className}
          />
          {isVideo && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-black/65 text-white shadow backdrop-blur-sm">
                <Play className="ml-0.5 h-4 w-4 fill-white" />
              </div>
            </div>
          )}
        </>
      ) : (
        <FileCategoryIcon category={file.category} extension={file.extension} className={iconClassName} />
      )}
    </div>
  );
}
