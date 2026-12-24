import type { PressResult } from "../shared/press";
import { normalizeCachedPress, pressWithOpenAI } from "./openai";
import { normalizeCacheKey, parsePressRequest, ValidationError } from "./validate";

const CACHE_TTL_SECONDS = 60 * 60 * 24;
const CACHE_HOST = "https://sideb.cache";

function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function clientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readCache(key: string): Promise<PressResult | null> {
  const cached = await caches.default.match(`${CACHE_HOST}/press/${key}`);
  if (!cached) return null;
  try {
    return (await cached.json()) as PressResult;
  } catch {
    return null;
  }
}

async function writeCache(key: string, result: PressResult): Promise<void> {
  const response = new Response(JSON.stringify(result), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}`,
    },
  });
  await caches.default.put(`${CACHE_HOST}/press/${key}`, response);
}

async function fallbackRateLimit(ip: string): Promise<boolean> {
  const windowId = Math.floor(Date.now() / 60_000);
  const cacheKey = `${CACHE_HOST}/ratelimit/${encodeURIComponent(ip)}/${windowId}`;
  const cached = await caches.default.match(cacheKey);
  const count = cached ? Number(await cached.text()) || 0 : 0;
  if (count >= 8) return false;
  await caches.default.put(
    cacheKey,
    new Response(String(count + 1), {
      headers: { "Cache-Control": "max-age=60" },
    }),
  );
  return true;
}

async function allowPress(request: Request, env: Env): Promise<boolean> {
  const ip = clientIp(request);
  if (env.PRESS_LIMITER) {
    const { success } = await env.PRESS_LIMITER.limit({ key: `press:${ip}` });
    if (!success) return false;
  }
  return fallbackRateLimit(ip);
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
  const cached = await readCache(cacheKey);
  if (cached) {
    return json({ ...normalizeCachedPress(cached), cached: true });
  }

  if (!env.OPENAI_API_KEY) {
    return json({ error: "The pressing plant is offline. Add an OpenAI key and try again." }, 503);
  }

  try {
    const result = await pressWithOpenAI(env.OPENAI_API_KEY, input, cacheKey);
    ctx.waitUntil(writeCache(cacheKey, result));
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

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({ ok: true, service: "sideb" });
    }

    if (url.pathname === "/api/press") {
      return handlePress(request, env, ctx);
    }

    if (url.pathname.startsWith("/api/")) {
      return json({ error: "Not found" }, 404);
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
