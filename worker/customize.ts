import type {
  CoverRequest,
  CoverResponse,
  CustomizeTitleRequest,
  CustomizeTitleResponse,
  TitleSuggestion,
} from "../shared/customize";

const CHAT_URL = "https://api.openai.com/v1/chat/completions";
const IMAGE_URL = "https://api.openai.com/v1/images/generations";
const MAX_IMAGE_BYTES = 1_800_000;

const TITLE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["titles"],
  properties: {
    titles: {
      type: "array",
      minItems: 3,
      maxItems: 3,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["en", "zh"],
        properties: {
          en: { type: "string" },
          zh: { type: "string" },
        },
      },
    },
  },
} as const;

interface ImagePayload {
  data?: Array<{ b64_json?: string; url?: string }>;
  output_format?: string;
}

function clip(text: string, max: number): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max).trim();
}

function sanitizeTitle(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = clip(value, max);
  return cleaned || null;
}

export function sanitizeTitleSuggestions(raw: unknown): TitleSuggestion[] {
  if (!raw || typeof raw !== "object") {
    throw new Error("Model returned incomplete title suggestions");
  }
  const titles = (raw as { titles?: unknown }).titles;
  if (!Array.isArray(titles)) {
    throw new Error("Model returned incomplete title suggestions");
  }

  const next = titles
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const item = entry as { en?: unknown; zh?: unknown };
      const en = sanitizeTitle(item.en, 64);
      const zh = sanitizeTitle(item.zh, 32);
      if (!en || !zh) return null;
      return { en, zh };
    })
    .filter((item): item is TitleSuggestion => item !== null)
    .slice(0, 3);

  if (next.length !== 3) {
    throw new Error("Model returned incomplete title suggestions");
  }
  return next;
}

function mimeFromFormat(format: string | undefined, fallback = "image/jpeg"): string {
  if (format === "png") return "image/png";
  if (format === "webp") return "image/webp";
  if (format === "jpeg" || format === "jpg") return "image/jpeg";
  return fallback;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function imageDataUrlFromOpenAI(payload: ImagePayload): Promise<string> {
  const first = payload.data?.[0];
  if (!first) {
    throw new Error("The pressing plant returned an empty sleeve");
  }

  if (first.b64_json) {
    const mime = mimeFromFormat(payload.output_format);
    return `data:${mime};base64,${first.b64_json}`;
  }

  if (first.url) {
    const response = await fetch(first.url);
    if (!response.ok) {
      throw new Error("The pressing plant could not fetch the sleeve art");
    }
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
      throw new Error("The sleeve art payload was unusable");
    }
    const mime = response.headers.get("content-type")?.split(";")[0]?.trim() || "image/jpeg";
    return `data:${mime};base64,${bytesToBase64(new Uint8Array(buffer))}`;
  }

  throw new Error("The pressing plant returned an empty sleeve");
}

function titleSystemPrompt(lang: CustomizeTitleRequest["lang"]): string {
  return [
    "You are the night clerk at SideB, a fictional Tokyo jazz kissa record counter.",
    "Invent 3 fresh, evocative bilingual fictional album titles for this pressing.",
    "Each title needs an English version and a natural Chinese rendering.",
    "Do not reuse the current title. Do not use real famous album names.",
    "Keep English titles short enough to print on a vinyl sleeve (2–6 words).",
    "Keep Chinese titles concise (about 4–12 characters).",
    lang === "zh"
      ? "The listener is reading Chinese; make the Chinese titles feel native, not translated stiffly."
      : "The listener is reading English; keep the English titles editorial and pressed.",
  ].join("\n");
}

export async function suggestTitlesWithOpenAI(
  apiKey: string,
  input: CustomizeTitleRequest,
): Promise<CustomizeTitleResponse> {
  const songs = input.songs
    .map((song, index) => `${index + 1}. ${song.title} — ${song.artist}`)
    .join("\n");
  const vibe = input.prompt ? `\nListener vibe: ${input.prompt}` : "";

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.9,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "sideb_title_suggestions",
            strict: true,
            schema: TITLE_SCHEMA,
          },
        },
        messages: [
          { role: "system", content: titleSystemPrompt(input.lang) },
          {
            role: "user",
            content: [
              `Persona: ${input.persona}`,
              `Current album title: ${input.currentTitle}`,
              `Songs:\n${songs}${vibe}`,
            ].join("\n"),
          },
        ],
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      console.error(
        JSON.stringify({ event: "customize_title_openai_error", status: response.status, detail: detail.slice(0, 400) }),
      );
      throw new Error("The pressing plant could not invent new titles");
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("The pressing plant returned an empty sleeve");
    }

    return { titles: sanitizeTitleSuggestions(JSON.parse(content) as unknown) };
  } finally {
    clearTimeout(timeout);
  }
}

function coverPrompt(input: CoverRequest): string {
  const tags = input.genreTags.join(", ");
  const direction = input.prompt ? ` Art direction from the listener: ${input.prompt}.` : "";
  return [
    "Square 1:1 vinyl record sleeve artwork, tactile print on warm cream paper.",
    "Tokyo late-night indie jazz-kissa mood, analog grain, subtle paper fiber, quiet luxury.",
    `Mood inspired by the fictional album \"${input.albumTitle}\" and persona \"${input.persona}\".`,
    `Genre atmosphere: ${tags}. Dominant accent color ${input.accentColor} used sparingly as ink or light.`,
    "Absolutely no text, no letters, no numbers, no logos, no typography, no watermark, no barcode, no tracklist.",
    "No garbled writing. Photographic or painted illustration only.",
    direction,
  ].join(" ");
}

async function requestCover(
  apiKey: string,
  model: string,
  prompt: string,
  signal: AbortSignal,
): Promise<ImagePayload> {
  const response = await fetch(IMAGE_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    signal,
    body: JSON.stringify({
      model,
      prompt,
      n: 1,
      size: "1024x1024",
      quality: "low",
      output_format: "jpeg",
      output_compression: 80,
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    const error = new Error("The pressing plant could not print this sleeve") as Error & {
      status?: number;
      detail?: string;
    };
    error.status = response.status;
    error.detail = detail.slice(0, 400);
    throw error;
  }

  return (await response.json()) as ImagePayload;
}

export async function generateCoverWithOpenAI(apiKey: string, input: CoverRequest): Promise<CoverResponse> {
  const prompt = coverPrompt(input);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55000);
  const models = ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];

  try {
    let lastError: unknown;
    for (const model of models) {
      try {
        const payload = await requestCover(apiKey, model, prompt, controller.signal);
        const imageDataUrl = await imageDataUrlFromOpenAI(payload);
        if (imageDataUrl.length > 2_400_000) {
          throw new Error("The sleeve art payload was unusable");
        }
        return { imageDataUrl };
      } catch (error) {
        lastError = error;
        const status = error && typeof error === "object" && "status" in error ? Number(error.status) : 0;
        console.error(
          JSON.stringify({
            event: "cover_openai_error",
            model,
            status,
            detail:
              error && typeof error === "object" && "detail" in error
                ? String(error.detail).slice(0, 400)
                : error instanceof Error
                  ? error.message
                  : "unknown",
          }),
        );
        if (status && status !== 400 && status !== 404) {
          break;
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error("The pressing plant could not print this sleeve");
  } finally {
    clearTimeout(timeout);
  }
}
