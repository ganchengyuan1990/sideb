import type {
  CoverRequest,
  CoverResponse,
  CustomizeTitleRequest,
  CustomizeTitleResponse,
} from "../shared/customize";
import type { PressRequest, PressResult, PreviewLang, PreviewResponse } from "../shared/press";
import type { SplitRequest, SplitResult } from "../shared/split";
import { lookupItunesPreview } from "../shared/preview-lookup";
import { normalizePreviewField } from "../shared/preview-match";

export async function pressVinyl(payload: PressRequest): Promise<PressResult> {
  const response = await fetch("/api/press", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as
    | (PressResult & { error?: string })
    | { error?: string }
    | null;

  if (!response.ok || !data || !("persona_title" in data)) {
    const message = data && "error" in data && data.error ? data.error : "Press failed";
    throw new Error(message);
  }

  return data;
}

export async function customizeTitles(payload: CustomizeTitleRequest): Promise<CustomizeTitleResponse> {
  const response = await fetch("/api/customize-title", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => null)) as
    | (CustomizeTitleResponse & { error?: string })
    | { error?: string }
    | null;
  if (!response.ok || !data || !("titles" in data) || !Array.isArray(data.titles)) {
    throw new Error(data && "error" in data && data.error ? data.error : "Press failed");
  }
  return data;
}

export async function generateCover(payload: CoverRequest): Promise<CoverResponse> {
  const response = await fetch("/api/cover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => null)) as
    | (CoverResponse & { error?: string })
    | { error?: string }
    | null;
  if (!response.ok || !data || !("imageDataUrl" in data) || !data.imageDataUrl) {
    throw new Error(data && "error" in data && data.error ? data.error : "Press failed");
  }
  return data;
}

export async function pressSplit(payload: SplitRequest): Promise<SplitResult> {
  const response = await fetch("/api/split", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as
    | (SplitResult & { error?: string })
    | { error?: string }
    | null;

  if (!response.ok || !data || !("compatibility_score" in data)) {
    const message = data && "error" in data && data.error ? data.error : "Press failed";
    throw new Error(message);
  }

  return data;
}

const previewMemory = new Map<string, Promise<PreviewResponse>>();

function previewKey(title: string, artist: string, lang: PreviewLang): string {
  return `${title.trim().toLowerCase()}|${artist.trim().toLowerCase()}|${lang}`;
}

function asPreviewHit(data: PreviewResponse | null): PreviewResponse | null {
  if (!data || data.found !== true || !data.previewUrl) return null;
  return data;
}

async function fetchWorkerPreview(
  title: string,
  artist: string,
  lang: PreviewLang,
): Promise<PreviewResponse | null> {
  const params = new URLSearchParams({
    title: title.trim(),
    artist: artist.trim(),
    lang,
  });
  const response = await fetch(`/api/preview?${params.toString()}`);
  const data = (await response.json().catch(() => null)) as PreviewResponse | null;
  return asPreviewHit(data);
}

async function fetchBrowserPreview(title: string, artist: string): Promise<PreviewResponse> {
  const lookup = await lookupItunesPreview(normalizePreviewField(title), normalizePreviewField(artist), {
    timeoutMs: 5000,
    headers: { Accept: "application/json, text/javascript" },
  });
  return lookup.result;
}

export async function fetchPreview(
  title: string,
  artist: string,
  lang: PreviewLang,
): Promise<PreviewResponse> {
  const key = previewKey(title, artist, lang);
  const existing = previewMemory.get(key);
  if (existing) return existing;

  const request = (async () => {
    try {
      const workerHit = await fetchWorkerPreview(title, artist, lang);
      if (workerHit) return workerHit;
    } catch {
      // Fall through to a direct iTunes lookup from the browser.
    }

    try {
      return await fetchBrowserPreview(title, artist);
    } catch {
      return { found: false } as const;
    }
  })();

  previewMemory.set(key, request);
  return request;
}
