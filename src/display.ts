import type { PressResult } from "../shared/press";
import type { SplitResult } from "../shared/split";
import type { Lang } from "./i18n";

export function albumTitle(result: PressResult, lang: Lang): string {
  if (lang === "zh") {
    const zh = result.album_title_zh?.trim();
    if (zh) return zh;
  }
  return result.album_title;
}

export function personaTitle(result: PressResult, lang: Lang): string {
  return lang === "zh" ? result.persona_title_zh : result.persona_title;
}

export function reviewText(result: PressResult, lang: Lang): string {
  return lang === "zh" ? result.review_zh : result.review_en;
}

export function genreTags(result: PressResult, lang: Lang): string[] {
  if (lang === "zh" && result.genre_tags_zh && result.genre_tags_zh.length > 0) {
    return result.genre_tags_zh;
  }
  return result.genre_tags;
}

export function splitAlbumTitle(result: SplitResult, lang: Lang): string {
  if (lang === "zh") {
    const zh = result.album_title_zh?.trim();
    if (zh) return zh;
  }
  return result.album_title;
}

export function relationTitle(result: SplitResult, lang: Lang): string {
  if (lang === "zh") {
    const zh = result.relation_title_zh?.trim();
    if (zh) return zh;
  }
  return result.relation_title;
}

export function splitReviewText(result: SplitResult, lang: Lang): string {
  if (lang === "zh") {
    const zh = result.review_zh?.trim();
    if (zh) return zh;
  }
  return result.review_en;
}

export function splitHook(result: SplitResult, lang: Lang): string {
  if (lang === "zh") {
    const zh = result.hook_zh?.trim();
    if (zh) return zh;
  }
  return result.hook_en;
}

export function splitGenreTags(result: SplitResult, lang: Lang): string[] {
  if (lang === "zh" && result.genre_tags_zh && result.genre_tags_zh.length > 0) {
    return result.genre_tags_zh;
  }
  return result.genre_tags;
}

export function songsMatch(
  left: { title: string; artist: string }[],
  right: { title: string; artist: string }[],
): boolean {
  if (left.length !== right.length) return false;
  return left.every((song, index) => {
    const other = right[index];
    return (
      song.title.trim().toLowerCase() === other.title.trim().toLowerCase() &&
      song.artist.trim().toLowerCase() === other.artist.trim().toLowerCase()
    );
  });
}
