export const CACHE_HOST = "https://sideb.cache";

export function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export function clientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function readCacheJson<T>(url: string): Promise<T | null> {
  const cached = await caches.default.match(url);
  if (!cached) return null;
  try {
    return (await cached.json()) as T;
  } catch {
    return null;
  }
}

export async function writeCacheJson(url: string, data: unknown, ttlSeconds: number): Promise<void> {
  const response = new Response(JSON.stringify(data), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${ttlSeconds}`,
    },
  });
  await caches.default.put(url, response);
}

export async function fallbackRateLimit(
  bucket: string,
  ip: string,
  limit: number,
): Promise<boolean> {
  const windowId = Math.floor(Date.now() / 60_000);
  const cacheKey = `${CACHE_HOST}/ratelimit/${bucket}/${encodeURIComponent(ip)}/${windowId}`;
  const cached = await caches.default.match(cacheKey);
  const count = cached ? Number(await cached.text()) || 0 : 0;
  if (count >= limit) return false;
  await caches.default.put(
    cacheKey,
    new Response(String(count + 1), {
      headers: { "Cache-Control": "max-age=60" },
    }),
  );
  return true;
}
