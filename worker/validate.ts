import {
  MAX_COVER_PROMPT,
  MAX_CUSTOM_PERSONA,
  MAX_CUSTOM_TITLE,
  MAX_TITLE_PROMPT,
  type CoverRequest,
  type CustomizeTitleRequest,
} from "../shared/customize.ts";
import { isSleeveAccent, type PressRequest, type SongInput, type Tone } from "../shared/press.ts";
import type { SplitRequest, SplitSideInput } from "../shared/split";

const MAX_FIELD = 80;
const MAX_NAME = 16;
const MAX_BODY_BYTES = 4096;
const MAX_SPLIT_BODY_BYTES = 8192;
const MAX_CUSTOMIZE_BODY_BYTES = 6144;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export function cleanField(value: unknown, label: string, max = MAX_FIELD): string {
  if (typeof value !== "string") {
    throw new ValidationError(`${label} is required`);
  }
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) {
    throw new ValidationError(`${label} is required`);
  }
  if (cleaned.length > max) {
    throw new ValidationError(`${label} must be ${max} characters or fewer`);
  }
  return cleaned;
}

function cleanOptionalPrompt(value: unknown, label: string, max: number): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") {
    throw new ValidationError(`${label} must be a string`);
  }
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) return undefined;
  if (cleaned.length > max) {
    throw new ValidationError(`${label} must be ${max} characters or fewer`);
  }
  return cleaned;
}

function parseLang(value: unknown): "en" | "zh" {
  if (value !== "en" && value !== "zh") {
    throw new ValidationError("Language must be en or zh");
  }
  return value;
}

function parseGenreTags(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 3) {
    throw new ValidationError("Genre tags must include 1 to 3 tags");
  }
  return value.map((tag, index) => cleanField(tag, `Genre tag ${index + 1}`, 24));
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

export async function parseCustomizeTitleRequest(request: Request): Promise<CustomizeTitleRequest> {
  const payload = await readJsonBody(request, MAX_CUSTOMIZE_BODY_BYTES);
  if (!Array.isArray(payload.songs) || payload.songs.length !== 3) {
    throw new ValidationError("Exactly 3 songs are required");
  }

  const prompt = cleanOptionalPrompt(payload.prompt, "Prompt", MAX_TITLE_PROMPT);
  return {
    songs: payload.songs.map((song, index) => parseSong(song, index)),
    persona: cleanField(payload.persona, "Persona", MAX_CUSTOM_PERSONA),
    currentTitle: cleanField(payload.currentTitle, "Current title", MAX_CUSTOM_TITLE),
    lang: parseLang(payload.lang),
    ...(prompt ? { prompt } : {}),
  };
}

export async function parseCoverRequest(request: Request): Promise<CoverRequest> {
  const payload = await readJsonBody(request, MAX_CUSTOMIZE_BODY_BYTES);
  const accentColor = cleanField(payload.accentColor, "Accent color", 16);
  if (!isSleeveAccent(accentColor)) {
    throw new ValidationError("Accent color is not in the sleeve palette");
  }

  const prompt = cleanOptionalPrompt(payload.prompt, "Prompt", MAX_COVER_PROMPT);
  return {
    albumTitle: cleanField(payload.albumTitle, "Album title", MAX_CUSTOM_TITLE),
    persona: cleanField(payload.persona, "Persona", MAX_CUSTOM_PERSONA),
    genreTags: parseGenreTags(payload.genreTags),
    accentColor,
    ...(prompt ? { prompt } : {}),
  };
}
