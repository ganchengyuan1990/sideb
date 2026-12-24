import type { SplitResult } from "./split";

export const ACCENT_COLORS = ["#C86D2D", "#2E6F5E", "#D9A441", "#8E3B46"] as const;
export const SLEEVE_ACCENT_COLORS = [
  "#C86D2D",
  "#2E6F5E",
  "#D9A441",
  "#8E3B46",
  "#2F486E",
  "#5B3E5E",
] as const;
export type AccentColor = (typeof SLEEVE_ACCENT_COLORS)[number];

export function isPressAccent(value: string): value is (typeof ACCENT_COLORS)[number] {
  return (ACCENT_COLORS as readonly string[]).includes(value);
}

export function isSleeveAccent(value: string): value is AccentColor {
  return (SLEEVE_ACCENT_COLORS as readonly string[]).includes(value);
}

export type Tone = "roast" | "poetic";

export interface SongInput {
  title: string;
  artist: string;
}

export interface HiddenGem {
  title: string;
  artist: string;
  why_en: string;
  why_zh: string;
  spotify_url: string;
  youtube_url: string;
}

export interface PressResult {
  persona_title: string;
  persona_title_zh: string;
  album_title: string;
  /** Optional for records saved before V1.1. */
  album_title_zh?: string;
  pressing_no: string;
  genre_tags: [string, string, string] | string[];
  /** Optional for records saved before V1.1. */
  genre_tags_zh?: string[];
  accent_color: AccentColor;
  review_en: string;
  review_zh: string;
  hidden_gems: HiddenGem[];
}

export interface PressRequest {
  songs: SongInput[];
  tone: Tone;
}

export interface ShelfItem {
  id: string;
  pressedAt: string;
  tone: Tone;
  songs: SongInput[];
  result: PressResult;
  /** Optional for records saved before V2. Missing kind is treated as solo. */
  kind?: "solo" | "split";
  songsB?: SongInput[];
  nameA?: string;
  nameB?: string;
  partnerName?: string;
  compatibility?: number;
  splitResult?: SplitResult;
  payloadA?: string;
  payloadB?: string;
  /** Tiny JPEG data URL for a customized sleeve cover. */
  coverImage?: string;
  /** Original titles and accent, used by Reset to original. */
  originalSleeve?: SleeveOriginal;
}

export interface SleeveOriginal {
  album_title: string;
  album_title_zh?: string;
  persona_title: string;
  persona_title_zh: string;
  accent_color: AccentColor;
  relation_title?: string;
  relation_title_zh?: string;
}

export type PreviewLang = "en" | "zh";

export interface PreviewHit {
  found: true;
  previewUrl: string;
  artworkUrl: string;
  trackViewUrl: string;
  trackName: string;
  artistName: string;
  country: string;
}

export interface PreviewMiss {
  found: false;
}

export type PreviewResponse = PreviewHit | PreviewMiss;
