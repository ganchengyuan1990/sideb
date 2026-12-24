import {
  ACCENT_COLORS,
  type AccentColor,
  type HiddenGem,
  type PressRequest,
  type PressResult,
} from "../shared/press";
import { spotifySearchUrl, youtubeSearchUrl } from "./urls";

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";

const PRESS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "persona_title",
    "persona_title_zh",
    "album_title",
    "pressing_no",
    "genre_tags",
    "accent_color",
    "review_en",
    "review_zh",
    "hidden_gems",
  ],
  properties: {
    persona_title: { type: "string" },
    persona_title_zh: { type: "string" },
    album_title: { type: "string" },
    pressing_no: { type: "string" },
    genre_tags: {
      type: "array",
      items: { type: "string" },
    },
    accent_color: {
      type: "string",
      enum: [...ACCENT_COLORS],
    },
    review_en: { type: "string" },
    review_zh: { type: "string" },
    hidden_gems: {
      type: "array",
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

interface ModelPress {
  persona_title: string;
  persona_title_zh: string;
  album_title: string;
  pressing_no: string;
  genre_tags: string[];
  accent_color: string;
  review_en: string;
  review_zh: string;
  hidden_gems: ModelGem[];
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function isAccent(value: string): value is AccentColor {
  return (ACCENT_COLORS as readonly string[]).includes(value);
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

export function sanitizePressResult(raw: ModelPress, seed: string): PressResult {
  const tags = (raw.genre_tags ?? [])
    .map((tag) => clip(String(tag), 24))
    .filter(Boolean)
    .slice(0, 3);
  while (tags.length < 3) tags.push("late-night");

  const gems = (raw.hidden_gems ?? [])
    .map(sanitizeGem)
    .filter((gem): gem is HiddenGem => gem !== null)
    .slice(0, 3);

  if (gems.length !== 3) {
    throw new Error("Model returned incomplete hidden gems");
  }

  const reviewEn = clip(raw.review_en ?? "", 520);
  const reviewZh = clip(raw.review_zh ?? "", 160);
  if (wordCount(reviewEn) < 20 || reviewZh.length < 20) {
    throw new Error("Model returned an incomplete review");
  }

  const pressing = /^\d{4}$/.test(raw.pressing_no?.trim() ?? "")
    ? raw.pressing_no.trim()
    : pressingFromHash(seed);

  return {
    persona_title: clip(raw.persona_title || "Late-Night Archivist", 48),
    persona_title_zh: clip(raw.persona_title_zh || "深夜档案员", 24),
    album_title: clip(raw.album_title || "After Hours Pressing", 64),
    pressing_no: pressing,
    genre_tags: tags,
    accent_color: isAccent(raw.accent_color) ? raw.accent_color : "#C86D2D",
    review_en: reviewEn,
    review_zh: reviewZh,
    hidden_gems: gems,
  };
}

function systemPrompt(tone: PressRequest["tone"]): string {
  const toneGuide =
    tone === "roast"
      ? "Tone: ROAST. Write a witty, sharp music-nerd roast. Tease the listener's taste with specific, affectionate jabs. Never cruel, never generic horoscope fluff."
      : "Tone: POETIC. Write warm late-night Tokyo jazz-kissa liner notes. Intimate, cinematic, analog, like a clerk sliding a sleeve across walnut.";

  return [
    "You are the night clerk at SideB, a fictional Tokyo jazz kissa record counter.",
    "The listener gives you 3 songs they keep on repeat. Press a music-persona vinyl for them.",
    toneGuide,
    "Rules:",
    "- persona_title: 2–4 English words, editorial, not a celebrity name.",
    "- persona_title_zh: concise Chinese persona title.",
    "- album_title: a fictional album title that feels pressed, not a real famous album.",
    "- pressing_no: a 4-digit catalog number as a string.",
    "- genre_tags: exactly 3 short tags.",
    "- accent_color: one of #C86D2D, #2E6F5E, #D9A441, #8E3B46.",
    "- review_en: 40–65 words.",
    "- review_zh: 60–95 Chinese characters.",
    "- hidden_gems: exactly 3 REAL, lesser-known songs that genuinely match the taste implied by the 3 inputs. Do not recommend the input songs. Prefer deep cuts, B-sides, or cult records. Each gem needs a real title and artist, plus why_en (one sentence) and why_zh (short Chinese reason).",
    "- Never invent fake song titles. If unsure, choose a real obscure track you know exists.",
  ].join("\n");
}

export async function pressWithOpenAI(
  apiKey: string,
  input: PressRequest,
  seed: string,
): Promise<PressResult> {
  const userSongs = input.songs
    .map((song, index) => `${index + 1}. ${song.title} — ${song.artist}`)
    .join("\n");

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
            name: "sideb_pressing",
            strict: true,
            schema: PRESS_SCHEMA,
          },
        },
        messages: [
          { role: "system", content: systemPrompt(input.tone) },
          {
            role: "user",
            content: `Press a SideB vinyl for these three songs on repeat:\n${userSongs}`,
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

    const parsed = JSON.parse(content) as ModelPress;
    return sanitizePressResult(parsed, seed);
  } finally {
    clearTimeout(timeout);
  }
}
