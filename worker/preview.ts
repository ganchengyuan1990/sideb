import type { PreviewLang, PreviewResponse } from "../shared/press";
import { lookupItunesPreview } from "../shared/preview-lookup";
import { normalizePreviewField, previewCacheMaterial } from "../shared/preview-match";
import {
  CACHE_HOST,
  clientIp,
  fallbackRateLimit,
  json,
  readCacheJson,
  sha256Hex,
  writeCacheJson,
} from "./http";

const HIT_TTL_SECONDS = 60 * 60 * 24;
const MISS_TTL_SECONDS = 60 * 30;
const PREVIEW_RATE_LIMIT = 30;
const MAX_FIELD = 80;
const UPSTREAM_TIMEOUT_MS = 4000;
const MISS: PreviewResponse = { found: false };
const ITUNES_HEADERS = {
  Accept: "application/json, text/javascript",
  "User-Agent": "SideB/1.1 (Cloudflare Worker; +https://sideb.iryryisyrisheisud231.workers.dev)",
};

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

  const lookup = await lookupItunesPreview(parsed.title, parsed.artist, {
    timeoutMs: UPSTREAM_TIMEOUT_MS,
    headers: ITUNES_HEADERS,
    onUpstreamError: (info) => {
      console.error(
        JSON.stringify({
          event: "preview_upstream_failed",
          ...info,
        }),
      );
    },
  });
  if (lookup.cacheable) {
    const ttl = lookup.result.found ? HIT_TTL_SECONDS : MISS_TTL_SECONDS;
    ctx.waitUntil(writeCacheJson(cacheUrl, lookup.result, ttl));
  }
  return json(lookup.result);
}
