import type { ShelfItem } from "../shared/press";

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

export function addToShelf(item: ShelfItem): ShelfItem[] {
  const next = [item, ...loadShelf().filter((entry) => entry.id !== item.id)].slice(0, MAX_ITEMS);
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
