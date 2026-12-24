import type { ShelfItem, SongInput, Tone } from "../shared/press";
import { songsMatch } from "./display";

const KEY = "sideb.shelf.v1";
const MAX_ITEMS = 24;

export function loadShelf(): ShelfItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isShelfItem).slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

export function saveShelf(items: ShelfItem[]): void {
  localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
}

function isSamePressing(entry: ShelfItem, songs: SongInput[], tone: Tone, pressingNo: string): boolean {
  if (entry.tone === tone && songsMatch(entry.songs, songs)) return true;
  return entry.result.pressing_no === pressingNo && songsMatch(entry.songs, songs);
}

export function addToShelf(item: ShelfItem): ShelfItem[] {
  const current = loadShelf();
  const existing = current.find((entry) =>
    isSamePressing(entry, item.songs, item.tone, item.result.pressing_no),
  );
  const nextItem: ShelfItem = existing
    ? { ...item, id: existing.id, pressedAt: item.pressedAt }
    : item;
  const next = [
    nextItem,
    ...current.filter(
      (entry) =>
        entry.id !== nextItem.id &&
        !isSamePressing(entry, item.songs, item.tone, item.result.pressing_no),
    ),
  ].slice(0, MAX_ITEMS);
  saveShelf(next);
  return next;
}

export function removeFromShelf(id: string): ShelfItem[] {
  const next = loadShelf().filter((entry) => entry.id !== id);
  saveShelf(next);
  return next;
}

function isShelfItem(value: unknown): value is ShelfItem {
  if (!value || typeof value !== "object") return false;
  const item = value as ShelfItem;
  return Boolean(item.id && item.result && Array.isArray(item.songs));
}
