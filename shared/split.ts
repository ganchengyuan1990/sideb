import type { AccentColor, HiddenGem, SongInput, Tone } from "./press";

const ACCENT_COLORS = ["#C86D2D", "#2E6F5E", "#D9A441", "#8E3B46", "#2F486E", "#5B3E5E"] as const;

export const SPLIT_INVITE_VERSION = 1;
export const MAX_INVITE_PAYLOAD = 1800;
export const MAX_NICKNAME = 16;
export const MAX_SONG_FIELD = 80;

export type SplitToneCode = "r" | "p";
export type SplitSongPair = [string, string];

export interface SplitInviteV1 {
  v: 1;
  n?: string;
  o: SplitToneCode;
  a: [SplitSongPair, SplitSongPair, SplitSongPair];
  e?: string;
  z?: string;
  l?: string;
  m?: string;
  c?: string;
  k?: string;
}

export interface SplitSideInput {
  name?: string;
  songs: SongInput[];
}

export interface SplitRequest {
  a: SplitSideInput;
  b: SplitSideInput;
  tone: Tone;
}

export interface SplitResult {
  compatibility_score: number;
  relation_title: string;
  relation_title_zh: string;
  album_title: string;
  album_title_zh: string;
  pressing_no: string;
  accent_color: AccentColor;
  genre_tags: [string, string, string] | string[];
  genre_tags_zh?: string[];
  review_en: string;
  review_zh: string;
  hook_en: string;
  hook_zh: string;
  shared_gems: HiddenGem[];
}

export interface SplitSnapshot {
  persona_title?: string;
  persona_title_zh?: string;
  album_title?: string;
  album_title_zh?: string;
  pressing_no?: string;
  accent_color?: string;
}

const SNAPSHOT_KEYS = ["e", "z", "l", "m", "c", "k"] as const;
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/g;

export function toneToCode(tone: Tone): SplitToneCode {
  return tone === "roast" ? "r" : "p";
}

export function codeToTone(code: SplitToneCode): Tone {
  return code === "r" ? "roast" : "poetic";
}

export function stripControlChars(value: string): string {
  return value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim();
}

export function sanitizeNickname(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = stripControlChars(value).slice(0, MAX_NICKNAME).trim();
  return cleaned || undefined;
}

export function sanitizeSongField(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = stripControlChars(value).slice(0, MAX_SONG_FIELD).trim();
  return cleaned || null;
}

export function sanitizePlain(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = stripControlChars(value).slice(0, max).trim();
  return cleaned || undefined;
}

export function displayNickname(name: string | undefined, lang: "en" | "zh", side: "a" | "b" = "a"): string {
  const cleaned = sanitizeNickname(name);
  if (cleaned) return cleaned;
  if (side === "b") return lang === "zh" ? "B 面的朋友" : "Someone on Side B";
  return lang === "zh" ? "A 面的朋友" : "Someone on Side A";
}

export function songsFromInvite(invite: SplitInviteV1): SongInput[] {
  return invite.a.map(([title, artist]) => ({ title, artist }));
}

export function inviteFromPress(options: {
  songs: SongInput[];
  tone: Tone;
  nickname?: string;
  snapshot?: SplitSnapshot;
}): SplitInviteV1 {
  const songs = options.songs.slice(0, 3).map((song) => {
    const title = sanitizeSongField(song.title) ?? "";
    const artist = sanitizeSongField(song.artist) ?? "";
    return [title, artist] as SplitSongPair;
  });

  const invite: SplitInviteV1 = {
    v: 1,
    o: toneToCode(options.tone),
    a: [songs[0] ?? ["", ""], songs[1] ?? ["", ""], songs[2] ?? ["", ""]],
  };

  const nickname = sanitizeNickname(options.nickname);
  if (nickname) invite.n = nickname;

  const snapshot = options.snapshot;
  if (snapshot) {
    const persona = sanitizePlain(snapshot.persona_title, 160);
    const personaZh = sanitizePlain(snapshot.persona_title_zh, 80);
    const album = sanitizePlain(snapshot.album_title, 160);
    const albumZh = sanitizePlain(snapshot.album_title_zh, 80);
    const pressing = sanitizePlain(snapshot.pressing_no, 8);
    const accent = sanitizePlain(snapshot.accent_color, 16);
    if (persona) invite.e = persona;
    if (personaZh) invite.z = personaZh;
    if (album) invite.l = album;
    if (albumZh) invite.m = albumZh;
    if (pressing) invite.c = pressing;
    if (accent && (ACCENT_COLORS as readonly string[]).includes(accent)) invite.k = accent;
  }

  return invite;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value: string): Uint8Array | null {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) return null;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function encodeJson(invite: SplitInviteV1): string {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(invite)));
}

function compactInvite(invite: SplitInviteV1, dropSnapshot: boolean, nickname?: string): SplitInviteV1 {
  const next: SplitInviteV1 = {
    v: 1,
    o: invite.o,
    a: invite.a,
  };
  const name = nickname === undefined ? invite.n : nickname;
  if (name) next.n = name;
  if (!dropSnapshot) {
    if (invite.e) next.e = invite.e;
    if (invite.z) next.z = invite.z;
    if (invite.l) next.l = invite.l;
    if (invite.m) next.m = invite.m;
    if (invite.c) next.c = invite.c;
    if (invite.k) next.k = invite.k;
  }
  return next;
}

export function encodeInvite(invite: SplitInviteV1): string {
  const sanitized = decodeInviteObject(invite);
  if (!sanitized) {
    throw new Error("Invite is invalid");
  }

  let encoded = encodeJson(sanitized);
  if (encoded.length <= MAX_INVITE_PAYLOAD) return encoded;

  const withoutSnapshot = compactInvite(sanitized, true);
  encoded = encodeJson(withoutSnapshot);
  if (encoded.length <= MAX_INVITE_PAYLOAD) return encoded;

  let nickname = withoutSnapshot.n ?? "";
  while (nickname.length > 0 && encoded.length > MAX_INVITE_PAYLOAD) {
    nickname = nickname.slice(0, -1);
    encoded = encodeJson(compactInvite(withoutSnapshot, true, nickname || undefined));
  }
  return encoded;
}

function parseSongPairs(value: unknown): SplitInviteV1["a"] | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const pairs: SplitSongPair[] = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length < 2) return null;
    const title = sanitizeSongField(entry[0]);
    const artist = sanitizeSongField(entry[1]);
    if (!title || !artist) return null;
    pairs.push([title, artist]);
  }
  return [pairs[0], pairs[1], pairs[2]];
}

function decodeInviteObject(value: unknown): SplitInviteV1 | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (raw.v !== SPLIT_INVITE_VERSION) return null;
  if (raw.o !== "r" && raw.o !== "p") return null;
  const songs = parseSongPairs(raw.a);
  if (!songs) return null;

  const invite: SplitInviteV1 = {
    v: 1,
    o: raw.o,
    a: songs,
  };

  const nickname = sanitizeNickname(raw.n);
  if (nickname) invite.n = nickname;

  const persona = sanitizePlain(raw.e, 160);
  const personaZh = sanitizePlain(raw.z, 80);
  const album = sanitizePlain(raw.l, 160);
  const albumZh = sanitizePlain(raw.m, 80);
  const pressing = sanitizePlain(raw.c, 8);
  const accent = sanitizePlain(raw.k, 16);
  if (persona) invite.e = persona;
  if (personaZh) invite.z = personaZh;
  if (album) invite.l = album;
  if (albumZh) invite.m = albumZh;
  if (pressing && /^\d{4}$/.test(pressing)) invite.c = pressing;
  if (accent && (ACCENT_COLORS as readonly string[]).includes(accent)) invite.k = accent;

  return invite;
}

export function decodeInvite(payload: string | null | undefined): SplitInviteV1 | null {
  if (!payload || typeof payload !== "string") return null;
  let raw = payload.trim();
  if (!raw) return null;
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // Keep the original payload if it was not URI-encoded.
  }

  const bytes = base64UrlToBytes(raw);
  if (!bytes) return null;

  try {
    const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return decodeInviteObject(JSON.parse(json) as unknown);
  } catch {
    return null;
  }
}

export function hasInviteSnapshot(invite: SplitInviteV1): boolean {
  return SNAPSHOT_KEYS.some((key) => Boolean(invite[key]));
}

export function snapshotAccent(invite: SplitInviteV1, fallback: AccentColor = "#C86D2D"): AccentColor {
  if (invite.k && (ACCENT_COLORS as readonly string[]).includes(invite.k)) {
    return invite.k as AccentColor;
  }
  return fallback;
}
