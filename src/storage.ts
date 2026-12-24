import type { ShelfItem } from "../shared/press";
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

function isSplitItem(entry: ShelfItem): boolean {
  return entry.kind === "split";
}

function isSamePressing(entry: ShelfItem, item: ShelfItem): boolean {
  if (isSplitItem(item) || isSplitItem(entry)) {
    if (!isSplitItem(item) || !isSplitItem(entry)) return false;
    return (
      entry.tone === item.tone &&
      songsMatch(entry.songs, item.songs) &&
      songsMatch(entry.songsB ?? [], item.songsB ?? [])
    );
  }
  if (entry.tone === item.tone && songsMatch(entry.songs, item.songs)) return true;
  return entry.result.pressing_no === item.result.pressing_no && songsMatch(entry.songs, item.songs);
}

export function addToShelf(item: ShelfItem): ShelfItem[] {
  const current = loadShelf();
  const existing = current.find((entry) => isSamePressing(entry, item));
  const nextItem: ShelfItem = existing
    ? { ...item, id: existing.id, pressedAt: item.pressedAt }
    : item;
  const next = [
    nextItem,
    ...current.filter((entry) => entry.id !== nextItem.id && !isSamePressing(entry, item)),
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
  if (!item.id || !Array.isArray(item.songs)) return false;
  if (item.kind === "split") {
    return Boolean(item.splitResult && Array.isArray(item.songsB));
  }
  return Boolean(item.result);
}

export function shelfKind(item: ShelfItem): "solo" | "split" {
  return item.kind === "split" ? "split" : "solo";
}
