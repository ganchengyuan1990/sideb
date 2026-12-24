import type { PressRequest, SongInput, Tone } from "../shared/press";

const MAX_FIELD = 80;
const MAX_BODY_BYTES = 4096;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

function cleanField(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new ValidationError(`${label} is required`);
  }
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) {
    throw new ValidationError(`${label} is required`);
  }
  if (cleaned.length > MAX_FIELD) {
    throw new ValidationError(`${label} must be ${MAX_FIELD} characters or fewer`);
  }
  return cleaned;
}

function parseSong(value: unknown, index: number): SongInput {
  if (!value || typeof value !== "object") {
    throw new ValidationError(`Song ${index + 1} is invalid`);
  }
  const song = value as Record<string, unknown>;
  return {
    title: cleanField(song.title, `Song ${index + 1} title`),
    artist: cleanField(song.artist, `Song ${index + 1} artist`),
  };
}

export async function parsePressRequest(request: Request): Promise<PressRequest> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ValidationError("Content-Type must be application/json");
  }

  const lengthHeader = request.headers.get("content-length");
  if (lengthHeader && Number(lengthHeader) > MAX_BODY_BYTES) {
    throw new ValidationError("Request body is too large");
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    throw new ValidationError("Request body is too large");
  }

  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    throw new ValidationError("Request body must be valid JSON");
  }

  if (!body || typeof body !== "object") {
    throw new ValidationError("Request body must be an object");
  }

  const payload = body as Record<string, unknown>;
  if (!Array.isArray(payload.songs) || payload.songs.length !== 3) {
    throw new ValidationError("Exactly 3 songs are required");
  }

  const tone = payload.tone;
  if (tone !== "roast" && tone !== "poetic") {
    throw new ValidationError("Tone must be roast or poetic");
  }

  return {
    songs: payload.songs.map((song, index) => parseSong(song, index)),
    tone: tone as Tone,
  };
}

export function normalizeCacheKey(input: PressRequest): string {
  const songs = input.songs
    .map((song) => `${song.title.toLowerCase()}::${song.artist.toLowerCase()}`)
    .join("|");
  return `${input.tone}|${songs}`;
}
