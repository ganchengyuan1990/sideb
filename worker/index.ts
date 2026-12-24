import type { PressResult } from "../shared/press";
import type { SplitResult } from "../shared/split";
import { generateCoverWithOpenAI, suggestTitlesWithOpenAI } from "./customize";
import {
  CACHE_HOST,
  clientIp,
  fallbackRateLimit,
  json,
  readCacheJson,
  sha256Hex,
  writeCacheJson,
} from "./http";
import { normalizeCachedPress, pressWithOpenAI } from "./openai";
import { handlePreview } from "./preview";
import { normalizeCachedSplit, splitWithOpenAI } from "./split";
import {
  normalizeCacheKey,
  normalizeSplitCacheKey,
  parseCoverRequest,
  parseCustomizeTitleRequest,
  parsePressRequest,
  parseSplitRequest,
  ValidationError,
} from "./validate";

const CACHE_TTL_SECONDS = 60 * 60 * 24;
const PRESS_RATE_LIMIT = 8;
const TITLE_RATE_LIMIT = 10;
const COVER_RATE_LIMIT = 3;

async function readPressCache(key: string): Promise<PressResult | null> {
  return readCacheJson<PressResult>(`${CACHE_HOST}/press/${key}`);
}

async function writePressCache(key: string, result: PressResult): Promise<void> {
  await writeCacheJson(`${CACHE_HOST}/press/${key}`, result, CACHE_TTL_SECONDS);
}

async function readSplitCache(key: string): Promise<SplitResult | null> {
  return readCacheJson<SplitResult>(`${CACHE_HOST}/split/${key}`);
}

async function writeSplitCache(key: string, result: SplitResult): Promise<void> {
  await writeCacheJson(`${CACHE_HOST}/split/${key}`, result, CACHE_TTL_SECONDS);
}

async function allowPress(request: Request, env: Env): Promise<boolean> {
  const ip = clientIp(request);
  if (env.PRESS_LIMITER) {
    const { success } = await env.PRESS_LIMITER.limit({ key: `press:${ip}` });
    if (!success) return false;
  }
  return fallbackRateLimit("press", ip, PRESS_RATE_LIMIT);
}

async function allowTitleCustomize(request: Request, env: Env): Promise<boolean> {
  const ip = clientIp(request);
  if (env.PRESS_LIMITER) {
    const { success } = await env.PRESS_LIMITER.limit({ key: `title:${ip}` });
    if (!success) return false;
  }
  return fallbackRateLimit("customize-title", ip, TITLE_RATE_LIMIT);
}

async function allowCover(request: Request, env: Env): Promise<boolean> {
  const ip = clientIp(request);
  if (env.COVER_LIMITER) {
    const { success } = await env.COVER_LIMITER.limit({ key: `cover:${ip}` });
    if (!success) return false;
  }
  return fallbackRateLimit("cover", ip, COVER_RATE_LIMIT);
}

async function handlePress(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  if (!(await allowPress(request, env))) {
    return json({ error: "Too many pressings. Wait a minute and try again." }, 429);
  }

  let input;
  try {
    input = await parsePressRequest(request);
  } catch (error) {
    const message = error instanceof ValidationError ? error.message : "Invalid request";
    return json({ error: message }, 400);
  }

  const cacheKey = await sha256Hex(normalizeCacheKey(input));
  const cached = await readPressCache(cacheKey);
  if (cached) {
    return json({ ...normalizeCachedPress(cached), cached: true });
  }

  if (!env.OPENAI_API_KEY) {
    return json({ error: "The pressing plant is offline. Add an OpenAI key and try again." }, 503);
  }

  try {
    const result = await pressWithOpenAI(env.OPENAI_API_KEY, input, cacheKey);
    ctx.waitUntil(writePressCache(cacheKey, result));
    return json(result);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "press_failed",
        message: error instanceof Error ? error.message : "unknown",
      }),
    );
    return json({ error: "The needle skipped. Try pressing again." }, 502);
  }
}

async function handleSplit(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  if (!(await allowPress(request, env))) {
    return json({ error: "Too many pressings. Wait a minute and try again." }, 429);
  }

  let input;
  try {
    input = await parseSplitRequest(request);
  } catch (error) {
    const message = error instanceof ValidationError ? error.message : "Invalid request";
    return json({ error: message }, 400);
  }

  const cacheKey = await sha256Hex(normalizeSplitCacheKey(input));
  const cached = await readSplitCache(cacheKey);
  if (cached) {
    return json({ ...normalizeCachedSplit(cached), cached: true });
  }

  if (!env.OPENAI_API_KEY) {
    return json({ error: "The pressing plant is offline. Add an OpenAI key and try again." }, 503);
  }

  try {
    const result = await splitWithOpenAI(env.OPENAI_API_KEY, input, cacheKey);
    ctx.waitUntil(writeSplitCache(cacheKey, result));
    return json(result);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "split_failed",
        message: error instanceof Error ? error.message : "unknown",
      }),
    );
    return json({ error: "The needle skipped. Try pressing again." }, 502);
  }
}

async function handleCustomizeTitle(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  if (!(await allowTitleCustomize(request, env))) {
    return json({ error: "Too many title sketches. Wait a minute and try again." }, 429);
  }

  let input;
  try {
    input = await parseCustomizeTitleRequest(request);
  } catch (error) {
    const message = error instanceof ValidationError ? error.message : "Invalid request";
    return json({ error: message }, 400);
  }

  if (!env.OPENAI_API_KEY) {
    return json({ error: "The pressing plant is offline. Add an OpenAI key and try again." }, 503);
  }

  try {
    const result = await suggestTitlesWithOpenAI(env.OPENAI_API_KEY, input);
    return json(result);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "customize_title_failed",
        message: error instanceof Error ? error.message : "unknown",
      }),
    );
    return json({ error: "The needle skipped. Try pressing again." }, 502);
  }
}

async function handleCover(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  if (!(await allowCover(request, env))) {
    return json({ error: "Too many sleeve prints. Wait a minute and try again." }, 429);
  }

  let input;
  try {
    input = await parseCoverRequest(request);
  } catch (error) {
    const message = error instanceof ValidationError ? error.message : "Invalid request";
    return json({ error: message }, 400);
  }

  if (!env.OPENAI_API_KEY) {
    return json({ error: "The pressing plant is offline. Add an OpenAI key and try again." }, 503);
  }

  try {
    const result = await generateCoverWithOpenAI(env.OPENAI_API_KEY, input);
    return json(result);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "cover_failed",
        message: error instanceof Error ? error.message : "unknown",
      }),
    );
    return json({ error: "The needle skipped. Try pressing again." }, 502);
  }
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({ ok: true, service: "sideb" });
    }

    if (url.pathname === "/api/press") {
      return handlePress(request, env, ctx);
    }

    if (url.pathname === "/api/split") {
      return handleSplit(request, env, ctx);
    }

    if (url.pathname === "/api/preview") {
      return handlePreview(request, env, ctx);
    }

    if (url.pathname === "/api/customize-title") {
      return handleCustomizeTitle(request, env);
    }

    if (url.pathname === "/api/cover") {
      return handleCover(request, env);
    }

    if (url.pathname.startsWith("/api/")) {
      return json({ error: "Not found" }, 404);
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
