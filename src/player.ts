import { useEffect, useState } from "react";
import {
  getSharedAudio,
  getSoundPrefs,
  playNeedleDrop,
  playNeedleLift,
  startCrackle,
  stopCrackle,
  subscribeSoundPrefs,
  unlockAudio,
} from "./audio";

export interface PlayerTrack {
  id: string;
  title: string;
  artist: string;
  previewUrl: string;
  artworkUrl?: string;
  trackViewUrl?: string;
}

export interface PlayerSnapshot {
  trackId: string | null;
  playing: boolean;
  currentTime: number;
  duration: number;
}

type PlayerListener = (snapshot: PlayerSnapshot) => void;

const IDLE: PlayerSnapshot = {
  trackId: null,
  playing: false,
  currentTime: 0,
  duration: 30,
};

let snapshot: PlayerSnapshot = { ...IDLE };
let currentTrack: PlayerTrack | null = null;
let bound = false;
const listeners = new Set<PlayerListener>();

function emit(): void {
  for (const listener of listeners) listener(snapshot);
}

function setSnapshot(next: Partial<PlayerSnapshot>): void {
  snapshot = { ...snapshot, ...next };
  emit();
}

function readDuration(audio: HTMLAudioElement): number {
  return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 30;
}

function bindAudio(): HTMLAudioElement {
  const audio = getSharedAudio();
  if (bound) return audio;
  bound = true;

  audio.addEventListener("timeupdate", () => {
    if (!currentTrack) return;
    setSnapshot({
      currentTime: audio.currentTime,
      duration: readDuration(audio),
    });
  });

  audio.addEventListener("ended", () => {
    finishPlayback(true);
  });

  audio.addEventListener("pause", () => {
    if (!currentTrack || audio.ended) return;
    if (snapshot.playing) {
      setSnapshot({ playing: false, currentTime: audio.currentTime });
    }
  });

  audio.addEventListener("play", () => {
    if (!currentTrack) return;
    setSnapshot({
      playing: true,
      duration: readDuration(audio),
    });
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopPlayback();
  });

  subscribeSoundPrefs((prefs) => {
    audio.muted = !prefs.enabled;
    if (!prefs.enabled || !prefs.crackle) stopCrackle();
    else if (snapshot.playing) startCrackle();
  });

  return audio;
}

function finishPlayback(liftNeedle: boolean): void {
  const audio = getSharedAudio();
  audio.pause();
  stopCrackle();
  if (liftNeedle && snapshot.trackId) playNeedleLift();
  currentTrack = null;
  snapshot = { ...IDLE };
  emit();
}

export function getPlayerSnapshot(): PlayerSnapshot {
  return snapshot;
}

export function subscribePlayer(listener: PlayerListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function playTrack(track: PlayerTrack): Promise<void> {
  unlockAudio();
  const audio = bindAudio();
  const prefs = getSoundPrefs();
  audio.muted = !prefs.enabled;

  if (currentTrack?.id === track.id && snapshot.playing) {
    pausePlayback();
    return;
  }

  const switching = Boolean(currentTrack && currentTrack.id !== track.id);
  if (switching || snapshot.playing) {
    audio.pause();
    stopCrackle();
    playNeedleLift();
  }

  currentTrack = track;
  setSnapshot({
    trackId: track.id,
    playing: false,
    currentTime: 0,
    duration: 30,
  });

  if (audio.src !== track.previewUrl) {
    audio.src = track.previewUrl;
  } else {
    audio.currentTime = 0;
  }

  playNeedleDrop();

  try {
    await audio.play();
    setSnapshot({
      trackId: track.id,
      playing: true,
      currentTime: audio.currentTime,
      duration: readDuration(audio),
    });
    if (prefs.crackle) startCrackle();
  } catch {
    finishPlayback(false);
  }
}

export function pausePlayback(): void {
  if (!currentTrack) return;
  const audio = getSharedAudio();
  audio.pause();
  stopCrackle();
  playNeedleLift();
  setSnapshot({
    playing: false,
    currentTime: audio.currentTime,
    duration: readDuration(audio),
  });
}

export function stopPlayback(): void {
  if (!currentTrack && !snapshot.trackId) {
    stopCrackle();
    return;
  }
  finishPlayback(Boolean(snapshot.playing || snapshot.trackId));
}

export function toggleTrack(track: PlayerTrack): void {
  if (currentTrack?.id === track.id && snapshot.playing) {
    pausePlayback();
    return;
  }
  void playTrack(track);
}

export function usePlayer(): PlayerSnapshot & {
  play: (track: PlayerTrack) => Promise<void>;
  pause: () => void;
  stop: () => void;
  toggle: (track: PlayerTrack) => void;
} {
  const [state, setState] = useState<PlayerSnapshot>(getPlayerSnapshot);

  useEffect(() => subscribePlayer(setState), []);

  return {
    ...state,
    play: playTrack,
    pause: pausePlayback,
    stop: stopPlayback,
    toggle: toggleTrack,
  };
}

export function formatClock(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const whole = Math.floor(safe);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}
