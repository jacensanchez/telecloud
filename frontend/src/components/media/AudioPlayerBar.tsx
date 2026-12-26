import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  ListMusic,
  X,
  Download,
  Music,
  Trash2,
  Loader2,
} from 'lucide-react';
import { useAudioPlayer } from '@/context/AudioPlayerContext';
import { getFileDownloadUrl } from '@/lib/api';
import { cn, formatBytes } from '@/lib/utils';

function formatTrackTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function AudioPlayerBar() {
  const {
    queue,
    currentIndex,
    currentTrack,
    isPlaying,
    isBuffering,
    bufferedPercent,
    errorMessage,
    currentTime,
    duration,
    volume,
    muted,
    playbackRate,
    queueOpen,
    setQueueOpen,
    togglePlay,
    nextTrack,
    prevTrack,
    seek,
    setVolume,
    toggleMute,
    cyclePlaybackRate,
    selectQueueIndex,
    removeFromQueue,
    closePlayer,
  } = useAudioPlayer();

  if (!currentTrack) return null;

  const playedPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="relative z-30 border-t border-border bg-card/95 backdrop-blur-md">
      {/* Queue Popover */}
      {queueOpen && (
        <div className="absolute bottom-full right-4 mb-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <span className="text-xs font-semibold text-foreground">
              Cola de reproducción ({queue.length})
            </span>
            <button
              type="button"
              onClick={() => setQueueOpen(false)}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted"
              aria-label="Cerrar cola"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="max-h-64 divide-y divide-border overflow-y-auto">
            {queue.map((item, idx) => (
              <div
                key={item.id}
                className={cn(
                  'flex items-center justify-between gap-2 px-3 py-2 text-xs',
                  idx === currentIndex ? 'bg-primary/10 text-primary' : 'hover:bg-muted/50'
                )}
              >
                <button
                  type="button"
                  onClick={() => selectQueueIndex(idx)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <Music className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate font-medium">{item.customName}</span>
                </button>
                <button
                  type="button"
                  onClick={() => removeFromQueue(item.id)}
                  className="rounded p-1 text-muted-foreground hover:text-destructive"
                  title="Quitar de la cola"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 lg:px-6">
        {/* Track Info */}
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:max-w-xs">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-pink-500 to-indigo-600 text-white shadow-sm">
            <Music className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground" title={currentTrack.customName}>
              {currentTrack.customName}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {errorMessage ? (
                <span className="text-destructive">{errorMessage}</span>
              ) : isBuffering ? (
                'Cargando buffer de audio...'
              ) : (
                `${formatBytes(currentTrack.sizeBytes)} · Pista ${currentIndex + 1} de ${queue.length}`
              )}
            </p>
          </div>
        </div>

        {/* Center Controls + Buffered Progress */}
        <div className="flex w-full flex-col items-center gap-1 sm:w-auto sm:flex-1 sm:max-w-lg">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={prevTrack}
              disabled={currentIndex <= 0 && currentTime <= 3}
              aria-label="Pista anterior"
              className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pausar audio' : 'Reproducir audio'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform hover:scale-105"
            >
              {isBuffering ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="ml-0.5 h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={nextTrack}
              disabled={currentIndex >= queue.length - 1}
              aria-label="Siguiente pista"
              className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>

          <div className="flex w-full items-center gap-2 text-[11px] text-muted-foreground">
            <span className="w-9 text-right font-mono">{formatTrackTime(currentTime)}</span>
            <div className="relative flex flex-1 items-center">
              <div className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary/30 transition-all duration-300"
                  style={{ width: `${bufferedPercent}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 bg-primary transition-all duration-150"
                  style={{ width: `${playedPercent}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={duration || 0}
                step={0.5}
                value={Math.min(currentTime, duration || 0)}
                onChange={(e) => seek(Number(e.target.value))}
                aria-label="Progreso de reproducción"
                className="relative z-10 h-3 w-full cursor-pointer opacity-0"
              />
            </div>
            <span className="w-9 font-mono">{formatTrackTime(duration)}</span>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={cyclePlaybackRate}
            title="Velocidad de reproducción"
            className="rounded-lg border border-border px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
          >
            {playbackRate}x
          </button>

          <div className="hidden items-center gap-1.5 md:flex">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Activar sonido' : 'Silenciar'}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Volumen"
              className="h-1.5 w-20 cursor-pointer accent-primary"
            />
          </div>

          <button
            type="button"
            onClick={() => setQueueOpen(!queueOpen)}
            title="Ver cola de reproducción"
            className={cn(
              'rounded-lg p-1.5 hover:bg-muted',
              queueOpen ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <ListMusic className="h-4 w-4" />
          </button>

          <a
            href={getFileDownloadUrl(currentTrack.id)}
            download
            title="Descargar pista"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Download className="h-4 w-4" />
          </a>

          <button
            type="button"
            onClick={closePlayer}
            aria-label="Cerrar reproductor"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
