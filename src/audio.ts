const SOUND_KEY = "sideb.sound.v1";
const SILENT_WAV =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";

export interface SoundPrefs {
  enabled: boolean;
  crackle: boolean;
}

type SoundListener = (prefs: SoundPrefs) => void;

const DEFAULT_PREFS: SoundPrefs = { enabled: true, crackle: false };

let prefs: SoundPrefs = loadPrefs();
let audioContext: AudioContext | null = null;
let sharedAudio: HTMLAudioElement | null = null;
let unlocked = false;
let crackleNodes: { stop: () => void } | null = null;
const listeners = new Set<SoundListener>();

function loadPrefs(): SoundPrefs {
  try {
    const raw = localStorage.getItem(SOUND_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<SoundPrefs>;
    return {
      enabled: parsed.enabled !== false,
      crackle: parsed.crackle === true,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function persistPrefs(): void {
  localStorage.setItem(SOUND_KEY, JSON.stringify(prefs));
  for (const listener of listeners) listener(prefs);
}

export function getSoundPrefs(): SoundPrefs {
  return prefs;
}

export function subscribeSoundPrefs(listener: SoundListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setSoundEnabled(enabled: boolean): void {
  prefs = { ...prefs, enabled };
  persistPrefs();
  if (!enabled) {
    stopCrackle();
    if (sharedAudio) sharedAudio.muted = true;
  } else if (sharedAudio) {
    sharedAudio.muted = false;
  }
}

export function setCrackleEnabled(crackle: boolean): void {
  prefs = { ...prefs, crackle };
  persistPrefs();
  if (!crackle) stopCrackle();
}

export function isAudioUnlocked(): boolean {
  return unlocked;
}

export function getSharedAudio(): HTMLAudioElement {
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.preload = "auto";
    sharedAudio.setAttribute("playsinline", "true");
    sharedAudio.muted = !prefs.enabled;
  }
  return sharedAudio;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioContext) audioContext = new Ctor();
  return audioContext;
}

export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    void ctx.resume();
  }

  const audio = getSharedAudio();
  if (!audio.getAttribute("src")) {
    audio.src = SILENT_WAV;
    const playAttempt = audio.play();
    if (playAttempt) {
      void playAttempt
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
        })
        .catch(() => undefined);
    }
  }

  unlocked = true;
}

function canPlayEffects(): boolean {
  return prefs.enabled && unlocked && audioContext !== null && audioContext.state === "running";
}

function noiseBuffer(ctx: AudioContext, seconds: number, brown: boolean): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    } else {
      data[i] = white;
    }
  }
  return buffer;
}

export function playNeedleDrop(): void {
  if (!canPlayEffects() || !audioContext) return;
  const ctx = audioContext;
  const now = ctx.currentTime;

  const thump = ctx.createOscillator();
  thump.type = "sine";
  thump.frequency.setValueAtTime(78, now);
  thump.frequency.exponentialRampToValueAtTime(42, now + 0.18);
  const thumpGain = ctx.createGain();
  thumpGain.gain.setValueAtTime(0.0001, now);
  thumpGain.gain.exponentialRampToValueAtTime(0.18, now + 0.012);
  thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
  thump.connect(thumpGain);
  thumpGain.connect(ctx.destination);
  thump.start(now);
  thump.stop(now + 0.26);

  const scratch = ctx.createBufferSource();
  scratch.buffer = noiseBuffer(ctx, 0.05, false);
  const bandpass = ctx.createBiquadFilter();
  bandpass.type = "bandpass";
  bandpass.frequency.value = 1800;
  bandpass.Q.value = 0.9;
  const scratchGain = ctx.createGain();
  scratchGain.gain.setValueAtTime(0.0001, now);
  scratchGain.gain.exponentialRampToValueAtTime(0.07, now + 0.006);
  scratchGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
  scratch.connect(bandpass);
  bandpass.connect(scratchGain);
  scratchGain.connect(ctx.destination);
  scratch.start(now);
  scratch.stop(now + 0.05);
}

export function playNeedleLift(): void {
  if (!canPlayEffects() || !audioContext) return;
  const ctx = audioContext;
  const now = ctx.currentTime;

  const click = ctx.createOscillator();
  click.type = "triangle";
  click.frequency.setValueAtTime(920, now);
  click.frequency.exponentialRampToValueAtTime(240, now + 0.07);
  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(0.0001, now);
  clickGain.gain.exponentialRampToValueAtTime(0.05, now + 0.004);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
  click.connect(clickGain);
  clickGain.connect(ctx.destination);
  click.start(now);
  click.stop(now + 0.09);

  const brush = ctx.createBufferSource();
  brush.buffer = noiseBuffer(ctx, 0.06, true);
  const filter = ctx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = 1200;
  const brushGain = ctx.createGain();
  brushGain.gain.setValueAtTime(0.03, now);
  brushGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
  brush.connect(filter);
  filter.connect(brushGain);
  brushGain.connect(ctx.destination);
  brush.start(now);
  brush.stop(now + 0.08);
}

export function startCrackle(): void {
  if (!prefs.enabled || !prefs.crackle || !canPlayEffects() || !audioContext) return;
  if (crackleNodes) return;

  const ctx = audioContext;
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx, 2.6, true);
  source.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 1400;
  filter.Q.value = 0.6;

  const gain = ctx.createGain();
  gain.gain.value = 0.028;

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start();

  let stopped = false;
  const popTimer = window.setInterval(() => {
    if (stopped || !prefs.enabled || !prefs.crackle || !audioContext) return;
    if (Math.random() > 0.42) return;
    const now = audioContext.currentTime;
    const pop = audioContext.createBufferSource();
    pop.buffer = noiseBuffer(audioContext, 0.018, false);
    const popFilter = audioContext.createBiquadFilter();
    popFilter.type = "bandpass";
    popFilter.frequency.value = 1800 + Math.random() * 1600;
    const popGain = audioContext.createGain();
    popGain.gain.setValueAtTime(0.035 + Math.random() * 0.02, now);
    popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    pop.connect(popFilter);
    popFilter.connect(popGain);
    popGain.connect(audioContext.destination);
    pop.start(now);
    pop.stop(now + 0.035);
  }, 280);

  crackleNodes = {
    stop: () => {
      stopped = true;
      window.clearInterval(popTimer);
      try {
        source.stop();
      } catch {
        // already stopped
      }
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    },
  };
}

export function stopCrackle(): void {
  crackleNodes?.stop();
  crackleNodes = null;
}
