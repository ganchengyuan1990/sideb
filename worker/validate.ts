import type { PressRequest, SongInput, Tone } from "../shared/press";
import type { SplitRequest, SplitSideInput } from "../shared/split";

const MAX_FIELD = 80;
const MAX_NAME = 16;
const MAX_BODY_BYTES = 4096;
const MAX_SPLIT_BODY_BYTES = 8192;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export function cleanField(value: unknown, label: string): string {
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

function cleanOptionalName(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") {
    throw new ValidationError(`${label} must be a string`);
  }
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) return undefined;
  if (cleaned.length > MAX_NAME) {
    throw new ValidationError(`${label} must be ${MAX_NAME} characters or fewer`);
  }
  return cleaned;
}

export function parseSong(value: unknown, index: number): SongInput {
  if (!value || typeof value !== "object") {
    throw new ValidationError(`Song ${index + 1} is invalid`);
  }
  const song = value as Record<string, unknown>;
  return {
    title: cleanField(song.title, `Song ${index + 1} title`),
    artist: cleanField(song.artist, `Song ${index + 1} artist`),
  };
}

async function readJsonBody(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ValidationError("Content-Type must be application/json");
  }

  const lengthHeader = request.headers.get("content-length");
  if (lengthHeader && Number(lengthHeader) > maxBytes) {
    throw new ValidationError("Request body is too large");
  }

  const raw = await request.text();
  if (raw.length > maxBytes) {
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

  return body as Record<string, unknown>;
}

function parseTone(value: unknown): Tone {
  if (value !== "roast" && value !== "poetic") {
    throw new ValidationError("Tone must be roast or poetic");
  }
  return value;
}

function parseSongList(value: unknown, label: string): SongInput[] {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new ValidationError(`${label} must include exactly 3 songs`);
  }
  return value.map((song, index) => parseSong(song, index));
}

function parseSplitSide(value: unknown, label: string): SplitSideInput {
  if (!value || typeof value !== "object") {
    throw new ValidationError(`${label} is required`);
  }
  const side = value as Record<string, unknown>;
  const name = cleanOptionalName(side.name, `${label} name`);
  return {
    ...(name ? { name } : {}),
    songs: parseSongList(side.songs, `${label} songs`),
  };
}

export async function parsePressRequest(request: Request): Promise<PressRequest> {
  const payload = await readJsonBody(request, MAX_BODY_BYTES);
  if (!Array.isArray(payload.songs) || payload.songs.length !== 3) {
    throw new ValidationError("Exactly 3 songs are required");
  }

  return {
    songs: payload.songs.map((song, index) => parseSong(song, index)),
    tone: parseTone(payload.tone),
  };
}

export async function parseSplitRequest(request: Request): Promise<SplitRequest> {
  const payload = await readJsonBody(request, MAX_SPLIT_BODY_BYTES);
  return {
    a: parseSplitSide(payload.a, "Side A"),
    b: parseSplitSide(payload.b, "Side B"),
    tone: parseTone(payload.tone),
  };
}

export function normalizeCacheKey(input: PressRequest): string {
  const songs = input.songs
    .map((song) => `${song.title.toLowerCase()}::${song.artist.toLowerCase()}`)
    .join("|");
  return `${input.tone}|${songs}`;
}

export function normalizeSplitCacheKey(input: SplitRequest): string {
  const side = (songs: SongInput[]) =>
    songs.map((song) => `${song.title.toLowerCase()}::${song.artist.toLowerCase()}`).join("|");
  return `${input.tone}|${side(input.a.songs)}|${side(input.b.songs)}`;
}
