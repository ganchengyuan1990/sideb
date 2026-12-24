import type { PreviewLang, PreviewResponse } from "../shared/press";
import {
  CACHE_HOST,
  clientIp,
  fallbackRateLimit,
  json,
  readCacheJson,
  sha256Hex,
  writeCacheJson,
} from "./http";
import {
  normalizePreviewField,
  pickBestPreview,
  previewCacheMaterial,
  storefrontsForQuery,
  type ItunesTrack,
} from "./preview-match";

const HIT_TTL_SECONDS = 60 * 60 * 24;
const MISS_TTL_SECONDS = 60 * 60 * 6;
const PREVIEW_RATE_LIMIT = 30;
const MAX_FIELD = 80;
const UPSTREAM_TIMEOUT_MS = 2500;
const MISS: PreviewResponse = { found: false };

interface ItunesSearchResponse {
  resultCount?: number;
  results?: ItunesTrack[];
}

function parseLang(value: string | null): PreviewLang | "" {
  if (value === "en" || value === "zh") return value;
  return "";
}

function parsePreviewQuery(url: URL): { title: string; artist: string; lang: PreviewLang | "" } | null {
  const title = normalizePreviewField(url.searchParams.get("title") ?? "");
  const artist = normalizePreviewField(url.searchParams.get("artist") ?? "");
  if (!title || !artist) return null;
  if (title.length > MAX_FIELD || artist.length > MAX_FIELD) return null;
  return { title, artist, lang: parseLang(url.searchParams.get("lang")) };
}

async function allowPreview(request: Request, env: Env): Promise<boolean> {
  const ip = clientIp(request);
  if (env.PREVIEW_LIMITER) {
    const { success } = await env.PREVIEW_LIMITER.limit({ key: `preview:${ip}` });
    if (!success) return false;
  }
  return fallbackRateLimit("preview", ip, PREVIEW_RATE_LIMIT);
}

async function searchItunes(term: string, country: string): Promise<ItunesTrack[] | null> {
  const endpoint = new URL("https://itunes.apple.com/search");
  endpoint.searchParams.set("term", term);
  endpoint.searchParams.set("entity", "song");
  endpoint.searchParams.set("limit", "5");
  endpoint.searchParams.set("country", country);

  try {
    const response = await fetch(endpoint, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: { Accept: "application/json, text/javascript" },
    });
    if (!response.ok) return null;
    const text = await response.text();
    const payload = JSON.parse(text) as ItunesSearchResponse;
    return Array.isArray(payload.results) ? payload.results : [];
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "preview_upstream_failed",
        country,
        message: error instanceof Error ? error.message : "unknown",
      }),
    );
    return null;
  }
}

async function lookupPreview(title: string, artist: string): Promise<{
  result: PreviewResponse;
  cacheable: boolean;
}> {
  const term = `${title} ${artist}`.trim();
  const storefronts = storefrontsForQuery(title, artist);
  let sawSuccessfulResponse = false;

  for (const country of storefronts) {
    const results = await searchItunes(term, country);
    if (results === null) continue;
    sawSuccessfulResponse = true;
    const match = pickBestPreview(results, title, artist);
    if (!match) continue;
    return {
      cacheable: true,
      result: {
        found: true,
        previewUrl: match.previewUrl,
        artworkUrl: match.artworkUrl,
        trackViewUrl: match.trackViewUrl,
        trackName: match.trackName,
        artistName: match.artistName,
        country,
      },
    };
  }

  return { result: MISS, cacheable: sawSuccessfulResponse };
}

export async function handlePreview(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  if (request.method !== "GET") {
    return json({ error: "Method not allowed" }, 405);
  }

  const parsed = parsePreviewQuery(new URL(request.url));
  if (!parsed) {
    return json(MISS);
  }

  if (!(await allowPreview(request, env))) {
    return json(MISS);
  }

  const cacheKey = await sha256Hex(previewCacheMaterial(parsed.title, parsed.artist, parsed.lang));
  const cacheUrl = `${CACHE_HOST}/preview/${cacheKey}`;
  const cached = await readCacheJson<PreviewResponse>(cacheUrl);
  if (cached && typeof cached.found === "boolean") {
    return json(cached);
  }

  const lookup = await lookupPreview(parsed.title, parsed.artist);
  if (lookup.cacheable) {
    const ttl = lookup.result.found ? HIT_TTL_SECONDS : MISS_TTL_SECONDS;
    ctx.waitUntil(writeCacheJson(cacheUrl, lookup.result, ttl));
  }
  return json(lookup.result);
}
