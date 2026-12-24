import {
  ACCENT_COLORS,
  isPressAccent,
  type AccentColor,
  type HiddenGem,
} from "../shared/press";
import type { SplitRequest, SplitResult } from "../shared/split";
import { spotifySearchUrl, youtubeSearchUrl } from "./urls";

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";

const SPLIT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "compatibility_score",
    "relation_title",
    "relation_title_zh",
    "album_title",
    "album_title_zh",
    "pressing_no",
    "accent_color",
    "genre_tags",
    "genre_tags_zh",
    "review_en",
    "review_zh",
    "hook_en",
    "hook_zh",
    "shared_gems",
  ],
  properties: {
    compatibility_score: { type: "integer" },
    relation_title: { type: "string" },
    relation_title_zh: { type: "string" },
    album_title: { type: "string" },
    album_title_zh: { type: "string" },
    pressing_no: { type: "string" },
    accent_color: {
      type: "string",
      enum: [...ACCENT_COLORS],
    },
    genre_tags: {
      type: "array",
      minItems: 3,
      maxItems: 3,
      items: { type: "string" },
    },
    genre_tags_zh: {
      type: "array",
      minItems: 3,
      maxItems: 3,
      items: { type: "string" },
    },
    review_en: { type: "string" },
    review_zh: { type: "string" },
    hook_en: { type: "string" },
    hook_zh: { type: "string" },
    shared_gems: {
      type: "array",
      minItems: 1,
      maxItems: 2,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "artist", "why_en", "why_zh"],
        properties: {
          title: { type: "string" },
          artist: { type: "string" },
          why_en: { type: "string" },
          why_zh: { type: "string" },
        },
      },
    },
  },
} as const;

interface ModelGem {
  title: string;
  artist: string;
  why_en: string;
  why_zh: string;
}

interface ModelSplit {
  compatibility_score: number;
  relation_title: string;
  relation_title_zh: string;
  album_title: string;
  album_title_zh?: string;
  pressing_no: string;
  genre_tags: string[];
  genre_tags_zh?: string[];
  accent_color: string;
  review_en: string;
  review_zh: string;
  hook_en: string;
  hook_zh: string;
  shared_gems: ModelGem[];
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function isAccent(value: string): value is AccentColor {
  return isPressAccent(value);
}

function clip(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max).trim();
}

function pressingFromHash(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 33 + seed.charCodeAt(i)) >>> 0;
  }
  return String((hash % 9000) + 1000);
}

function sanitizeGem(gem: ModelGem): HiddenGem | null {
  const title = clip(gem.title ?? "", 80);
  const artist = clip(gem.artist ?? "", 80);
  const why_en = clip(gem.why_en ?? "", 180);
  const why_zh = clip(gem.why_zh ?? "", 80);
  if (!title || !artist || !why_en || !why_zh) return null;
  return {
    title,
    artist,
    why_en,
    why_zh,
    spotify_url: spotifySearchUrl(title, artist),
    youtube_url: youtubeSearchUrl(title, artist),
  };
}

function clipTags(tags: string[] | undefined, fallback: string[], max: number): string[] {
  const next = (tags ?? [])
    .map((tag) => clip(String(tag), max))
    .filter(Boolean)
    .slice(0, 3);
  while (next.length < 3) next.push(fallback[next.length] ?? fallback[0] ?? "late-night");
  return next;
}

function clampScore(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return 50;
  return Math.max(0, Math.min(100, Math.round(numeric)));
}

export function sanitizeSplitResult(raw: ModelSplit, seed: string): SplitResult {
  const tags = clipTags(raw.genre_tags, ["late-night", "split-single", "analog"], 24);
  const tagsZh = clipTags(raw.genre_tags_zh, tags, 16);

  const gems = (raw.shared_gems ?? [])
    .map(sanitizeGem)
    .filter((gem): gem is HiddenGem => gem !== null)
    .slice(0, 2);

  if (gems.length < 1) {
    throw new Error("Model returned incomplete shared gems");
  }

  const reviewEn = clip(raw.review_en ?? "", 560);
  const reviewZh = clip(raw.review_zh ?? "", 160);
  if (wordCount(reviewEn) < 20 || reviewZh.length < 20) {
    throw new Error("Model returned an incomplete review");
  }

  const hookEn = clip(raw.hook_en ?? "", 90);
  const hookZh = clip(raw.hook_zh ?? "", 32);
  if (!hookEn || !hookZh) {
    throw new Error("Model returned an incomplete hook");
  }

  const pressing = /^\d{4}$/.test(raw.pressing_no?.trim() ?? "")
    ? raw.pressing_no.trim()
    : pressingFromHash(seed);

  const albumTitle = clip(raw.album_title || "Split After Hours", 64);
  const albumTitleZh = clip(raw.album_title_zh || albumTitle, 32);

  return {
    compatibility_score: clampScore(raw.compatibility_score),
    relation_title: clip(raw.relation_title || "Late-Night Fellow Travelers", 48),
    relation_title_zh: clip(raw.relation_title_zh || "深夜同路人", 24),
    album_title: albumTitle,
    album_title_zh: albumTitleZh,
    pressing_no: pressing,
    genre_tags: tags,
    genre_tags_zh: tagsZh,
    accent_color: isAccent(raw.accent_color) ? raw.accent_color : "#C86D2D",
    review_en: reviewEn,
    review_zh: reviewZh,
    hook_en: hookEn,
    hook_zh: hookZh,
    shared_gems: gems,
  };
}

export function normalizeCachedSplit(raw: SplitResult): SplitResult {
  return {
    ...raw,
    album_title_zh: raw.album_title_zh?.trim() || raw.album_title,
    genre_tags_zh:
      raw.genre_tags_zh && raw.genre_tags_zh.length > 0 ? raw.genre_tags_zh : raw.genre_tags,
    hook_zh: raw.hook_zh?.trim() || raw.hook_en,
    relation_title_zh: raw.relation_title_zh?.trim() || raw.relation_title,
    shared_gems: (raw.shared_gems ?? []).map((gem) => ({
      ...gem,
      spotify_url: gem.spotify_url || spotifySearchUrl(gem.title, gem.artist),
      youtube_url: gem.youtube_url || youtubeSearchUrl(gem.title, gem.artist),
    })),
  };
}

function systemPrompt(tone: SplitRequest["tone"]): string {
  const toneGuide =
    tone === "roast"
      ? [
          "Tone: ROAST.",
          "Write a witty, playful comparison of THESE two sides.",
          "Name the actual tracks or artists and jab the specific crate-digger tells.",
          "Be affectionate, never cruel, never mean-spirited. No generic 'you two are perfect'.",
        ].join(" ")
      : [
          "Tone: POETIC.",
          "Write evocative late-night Tokyo jazz-kissa liner notes comparing the sonic weather of THESE two sides.",
          "Intimate, cinematic, analog — a clerk holding two sleeves under one lamp.",
        ].join(" ");

  return [
    "You are the night clerk at SideB, a fictional Tokyo jazz kissa record counter.",
    "Two listeners each left 3 songs. Press a shared Split 7-inch: Side A × Side B.",
    toneGuide,
    "Rules:",
    "- compatibility_score: integer 0–100. Spread scores realistically. Near-identical tastes land 85–98. Clear opposites land 10–30. Mixed shelves land in between. Do NOT cluster everything around 70.",
    "- relation_title: 2–4 punchy English words, e.g. Late-Night Fellow Travelers or Playlist Nemeses.",
    "- relation_title_zh: concise Chinese rendering of that relationship title.",
    "- album_title: a fictional English split-single title that feels pressed.",
    "- album_title_zh: a natural Chinese rendering of that fictional title.",
    "- pressing_no: a 4-digit catalog number as a string.",
    "- genre_tags: exactly 3 short English tags describing the shared pressing.",
    "- genre_tags_zh: exactly 3 short Chinese tags matching genre_tags in order.",
    "- accent_color: one of #C86D2D, #2E6F5E, #D9A441, #8E3B46.",
    "- review_en: 45–75 words. A late-night Tokyo clerk comparing both sides.",
    "- review_zh: 70–110 Chinese characters.",
    "- Do NOT include listener nicknames or personal names in review_en, review_zh, hook_en, or hook_zh.",
    "- hook_en: one sharp pull quote, at most 90 characters.",
    "- hook_zh: one sharp Chinese pull quote, at most 32 characters.",
    "- shared_gems: 1 or 2 REAL deeper cuts etched as hidden tracks in the run-out groove. Each title MUST be accurately attributed to the artist who actually recorded it. Never invent a title, never swap artists.",
    "- Shared gems must not repeat any of the six input songs, and should not be the artist's top-3 most famous mainstream hits.",
    "- If you are not certain a track exists with that exact title and artist, pick a different real track you know exists.",
    "- Each gem needs why_en and why_zh that explicitly bridge one specific Side A song or mood with one specific Side B song or mood. Name or clearly nod to both source tracks. Do not write a generic 'fits both tastes' line.",
  ].join("\n");
}

function formatSide(label: string, songs: SplitRequest["a"]["songs"]): string {
  return [
    `${label}:`,
    ...songs.map((song, index) => `${index + 1}. ${song.title} — ${song.artist}`),
  ].join("\n");
}

export async function splitWithOpenAI(
  apiKey: string,
  input: SplitRequest,
  seed: string,
): Promise<SplitResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch(OPENAI_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.8,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "sideb_split",
            strict: true,
            schema: SPLIT_SCHEMA,
          },
        },
        messages: [
          { role: "system", content: systemPrompt(input.tone) },
          {
            role: "user",
            content: `Press a Split 7-inch for these two sides:\n${formatSide("Side A", input.a.songs)}\n${formatSide("Side B", input.b.songs)}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      console.error(JSON.stringify({ event: "openai_error", status: response.status, detail: detail.slice(0, 400) }));
      throw new Error("The pressing plant could not finish this record");
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("The pressing plant returned an empty sleeve");
    }

    const parsed = JSON.parse(content) as ModelSplit;
    return sanitizeSplitResult(parsed, seed);
  } finally {
    clearTimeout(timeout);
  }
}
