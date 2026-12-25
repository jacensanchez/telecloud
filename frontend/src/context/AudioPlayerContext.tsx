import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { FileItem } from '@/types/api';
import { getFileStreamUrl } from '@/lib/api';

interface AudioPlayerContextValue {
  queue: FileItem[];
  currentIndex: number;
  currentTrack: FileItem | null;
  isPlaying: boolean;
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
  const [queue, setQueue] = useState<FileItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [queueOpen, setQueueOpen] = useState(false);

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;

  useEffect(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.preload = 'metadata';
    }
    const audio = audioRef.current;

    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onLoadedMetadata = () => setDuration(audio.duration || 0);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => {
      setCurrentIndex((prev) => {
        if (prev >= 0 && prev + 1 < queue.length) {
          return prev + 1;
        }
        setIsPlaying(false);
        return prev;
      });
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
    };
  }, [queue.length]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!currentTrack) {
      audio.pause();
      audio.removeAttribute('src');
      setCurrentTime(0);
      setDuration(0);
      setIsPlaying(false);
      return;
    }

    const nextSrc = getFileStreamUrl(currentTrack.id);
    if (audio.src !== window.location.origin + nextSrc && audio.src !== nextSrc) {
      audio.src = nextSrc;
      audio.volume = muted ? 0 : volume;
      audio.playbackRate = playbackRate;
      audio.load();
      audio.play().catch(() => {
        setIsPlaying(false);
      });
    }
  }, [currentTrack, muted, playbackRate, volume]);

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
    setQueue(list);
    setCurrentIndex(idx >= 0 ? idx : 0);
    if (audioRef.current && audioRef.current.src.includes(track.id)) {
      audioRef.current.play().catch(() => undefined);
    }
  }, []);

  const addToQueue = useCallback((track: FileItem) => {
    setQueue((prev) => {
      if (prev.some((t) => t.id === track.id)) return prev;
      const next = [...prev, track];
      if (prev.length === 0) {
        setCurrentIndex(0);
      }
      return next;
    });
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }, [currentTrack]);

  const nextTrack = useCallback(() => {
    setCurrentIndex((prev) => (prev + 1 < queue.length ? prev + 1 : prev));
  }, [queue.length]);

  const prevTrack = useCallback(() => {
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      return;
    }
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : prev));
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
    setQueue([]);
    setCurrentIndex(-1);
    setQueueOpen(false);
  }, []);

  // Spacebar shortcut to play/pause when audio player is active and user is not typing
  useEffect(() => {
    if (!currentTrack) return;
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
  }, [currentTrack, togglePlay]);

  return (
    <AudioPlayerContext.Provider
      value={{
        queue,
        currentIndex,
        currentTrack,
        isPlaying,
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
