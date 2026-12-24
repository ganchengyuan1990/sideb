import type { SongInput } from "./press";

export const MAX_TITLE_PROMPT = 120;
export const MAX_COVER_PROMPT = 200;
export const MAX_CUSTOM_TITLE = 64;
export const MAX_CUSTOM_PERSONA = 48;

export interface TitleSuggestion {
  en: string;
  zh: string;
}

export interface CustomizeTitleRequest {
  songs: SongInput[];
  persona: string;
  currentTitle: string;
  prompt?: string;
  lang: "en" | "zh";
}

export interface CustomizeTitleResponse {
  titles: TitleSuggestion[];
}

export interface CoverRequest {
  albumTitle: string;
  persona: string;
  genreTags: string[];
  accentColor: string;
  prompt?: string;
}

export interface CoverResponse {
  imageDataUrl: string;
}
