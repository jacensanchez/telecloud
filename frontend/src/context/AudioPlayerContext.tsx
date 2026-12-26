import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { FileItem } from '@/types/api';
import { apiRequest, getFileStreamUrl } from '@/lib/api';

interface AudioPlayerContextValue {
  queue: FileItem[];
  currentIndex: number;
  currentTrack: FileItem | null;
  isPlaying: boolean;
  isBuffering: boolean;
  bufferedPercent: number;
  errorMessage: string | null;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  queueOpen: boolean;
  setQueueOpen: (open: boolean) => void;
  playTrack: (track: FileItem, trackList?: FileItem[]) => void;
  addToQueue: (track: FileItem) => void;
  togglePlay: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seek: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  cyclePlaybackRate: () => void;
  selectQueueIndex: (idx: number) => void;
  removeFromQueue: (fileId: string) => void;
  closePlayer: () => void;
}

const AudioPlayerContext = createContext<AudioPlayerContextValue | null>(null);

const RATES = [1, 1.25, 1.5, 2];

export function AudioPlayerProvider({ children }: { children: React.ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const queueRef = useRef<FileItem[]>([]);
  const shouldPlayRef = useRef(false);
  const loadedTrackIdRef = useRef<string | null>(null);
  const prefetchedIdsRef = useRef<Set<string>>(new Set());

  const [queue, setQueue] = useState<FileItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [queueOpen, setQueueOpen] = useState(false);

  queueRef.current = queue;
  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const currentTrackId = currentTrack?.id || null;

  // Initialize single persistent HTMLAudioElement once
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audioRef.current = audio;

    const updateBuffer = () => {
      if (audio.duration > 0 && audio.buffered.length > 0) {
        const end = audio.buffered.end(audio.buffered.length - 1);
        setBufferedPercent(Math.min(100, Math.round((end / audio.duration) * 100)));
      }
    };

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
      updateBuffer();
    };
    const onLoadedMetadata = () => {
      setDuration(audio.duration || 0);
      updateBuffer();
    };
    const onProgress = () => updateBuffer();
    const onWaiting = () => setIsBuffering(true);
    const onCanPlay = () => {
      setIsBuffering(false);
      setErrorMessage(null);
      if (shouldPlayRef.current && audio.paused) {
        audio.play().catch(() => undefined);
      }
    };
    const onPlaying = () => {
      setIsPlaying(true);
      setIsBuffering(false);
      setErrorMessage(null);
    };
    const onPause = () => {
      if (!audio.ended) {
        setIsPlaying(false);
      }
    };
    const onError = () => {
      setIsBuffering(false);
      setIsPlaying(false);
      if (loadedTrackIdRef.current) {
        setErrorMessage('No se pudo cargar este audio. Pulsa Play para reintentar.');
      }
    };
    const onEnded = () => {
      setCurrentIndex((prev) => {
        const total = queueRef.current.length;
        if (prev >= 0 && prev + 1 < total) {
          shouldPlayRef.current = true;
          return prev + 1;
        }
        shouldPlayRef.current = false;
        setIsPlaying(false);
        return prev;
      });
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('progress', onProgress);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('error', onError);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('progress', onProgress);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('ended', onEnded);
    };
  }, []);

  // Load new track cleanly whenever currentTrackId changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentTrackId) {
      loadedTrackIdRef.current = null;
      shouldPlayRef.current = false;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setCurrentTime(0);
      setDuration(0);
      setBufferedPercent(0);
      setIsPlaying(false);
      setIsBuffering(false);
      setErrorMessage(null);
      return;
    }

    if (loadedTrackIdRef.current !== currentTrackId) {
      loadedTrackIdRef.current = currentTrackId;
      shouldPlayRef.current = true;
      setErrorMessage(null);
      setCurrentTime(0);
      setDuration(0);
      setBufferedPercent(0);
      setIsBuffering(true);

      const nextSrc = getFileStreamUrl(currentTrackId);
      audio.pause();
      audio.src = nextSrc;
      audio.volume = muted ? 0 : volume;
      audio.playbackRate = playbackRate;
      audio.load();

      audio.play().catch((err: unknown) => {
        // Ignore AbortError while new src is still buffering; onCanPlay will start playback
        const name = (err as { name?: string })?.name;
        if (name !== 'AbortError') {
          setIsPlaying(false);
        }
      });
    }

    // Background prefetch next track in server buffer so switching songs is instant
    const nextItem = queueRef.current[currentIndex + 1];
    if (nextItem && !prefetchedIdsRef.current.has(nextItem.id)) {
      prefetchedIdsRef.current.add(nextItem.id);
      apiRequest(`/files/${nextItem.id}/prefetch`, { method: 'POST' }).catch(() => {
        prefetchedIdsRef.current.delete(nextItem.id);
      });
    }
  }, [currentTrackId, currentIndex]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const playTrack = useCallback((track: FileItem, trackList?: FileItem[]) => {
    const list = trackList && trackList.length > 0 ? trackList : [track];
    const idx = list.findIndex((t) => t.id === track.id);
    shouldPlayRef.current = true;
    setErrorMessage(null);
    setQueue(list);
    setCurrentIndex(idx >= 0 ? idx : 0);

    // If user clicked the exact same track already loaded, resume or replay cleanly
    if (loadedTrackIdRef.current === track.id && audioRef.current) {
      if (audioRef.current.ended) {
        audioRef.current.currentTime = 0;
      }
      audioRef.current.play().catch(() => undefined);
    }
  }, []);

  const addToQueue = useCallback((track: FileItem) => {
    setQueue((prev) => {
      if (prev.some((t) => t.id === track.id)) return prev;
      const next = [...prev, track];
      if (prev.length === 0) {
        shouldPlayRef.current = true;
        setCurrentIndex(0);
      }
      return next;
    });
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrackId) return;
    if (audio.paused) {
      shouldPlayRef.current = true;
      setErrorMessage(null);
      if (audio.error) {
        audio.load();
      }
      audio.play().catch(() => undefined);
    } else {
      shouldPlayRef.current = false;
      audio.pause();
    }
  }, [currentTrackId]);

  const nextTrack = useCallback(() => {
    setCurrentIndex((prev) => {
      if (prev + 1 < queueRef.current.length) {
        shouldPlayRef.current = true;
        return prev + 1;
      }
      return prev;
    });
  }, []);

  const prevTrack = useCallback(() => {
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      return;
    }
    setCurrentIndex((prev) => {
      if (prev > 0) {
        shouldPlayRef.current = true;
        return prev - 1;
      }
      return prev;
    });
  }, []);

  const seek = useCallback((seconds: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = seconds;
      setCurrentTime(seconds);
    }
  }, []);

  const setVolume = useCallback((vol: number) => {
    setMuted(false);
    setVolumeState(Math.max(0, Math.min(1, vol)));
  }, []);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);

  const cyclePlaybackRate = useCallback(() => {
    setPlaybackRate((prev) => {
      const idx = RATES.indexOf(prev);
      return RATES[(idx + 1) % RATES.length];
    });
  }, []);

  const selectQueueIndex = useCallback((idx: number) => {
    shouldPlayRef.current = true;
    setCurrentIndex(idx);
  }, []);

  const removeFromQueue = useCallback((fileId: string) => {
    setQueue((prev) => {
      const idx = prev.findIndex((t) => t.id === fileId);
      if (idx === -1) return prev;
      const next = prev.filter((t) => t.id !== fileId);
      setCurrentIndex((curr) => {
        if (next.length === 0) return -1;
        if (idx < curr) return curr - 1;
        if (idx === curr) return Math.min(curr, next.length - 1);
        return curr;
      });
      return next;
    });
  }, []);

  const closePlayer = useCallback(() => {
    shouldPlayRef.current = false;
    setQueue([]);
    setCurrentIndex(-1);
    setQueueOpen(false);
  }, []);

  // Spacebar shortcut to play/pause when audio player is active and user is not typing
  useEffect(() => {
    if (!currentTrackId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.isContentEditable) {
        return;
      }
      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentTrackId, togglePlay]);

  return (
    <AudioPlayerContext.Provider
      value={{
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
        playTrack,
        addToQueue,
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
      }}
    >
      {children}
    </AudioPlayerContext.Provider>
  );
}

export function useAudioPlayer() {
  const ctx = useContext(AudioPlayerContext);
  if (!ctx) throw new Error('useAudioPlayer must be used inside AudioPlayerProvider');
  return ctx;
}
