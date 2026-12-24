import { isSleeveAccent } from "../shared/press.ts";
import { readFileSync } from "node:fs";
import { imageDataUrlFromOpenAI, sanitizeTitleSuggestions } from "../worker/customize.ts";
import {
  parseCoverRequest,
  parseCustomizeTitleRequest,
  ValidationError,
} from "../worker/validate.ts";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function jsonRequest(url, body) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const songs = [
  { title: "Midnight Pretenders", artist: "Tomoko Aran" },
  { title: "Sparkle", artist: "Tatsuro Yamashita" },
  { title: "Plastic Love", artist: "Mariya Takeuchi" },
];

const titleBody = {
  songs,
  persona: "Night Bus Regular",
  currentTitle: "Last Train Gloss",
  prompt: "rain on the last train",
  lang: "en",
};

const parsedTitle = await parseCustomizeTitleRequest(
  jsonRequest("https://sideb.test/api/customize-title", titleBody),
);
assert(parsedTitle.songs.length === 3, "title request should keep 3 songs");
assert(parsedTitle.prompt === "rain on the last train", "optional title prompt should parse");
assert(parsedTitle.lang === "en", "language should parse");

let failed = false;
try {
  await parseCustomizeTitleRequest(
    jsonRequest("https://sideb.test/api/customize-title", {
      ...titleBody,
      prompt: "x".repeat(121),
    }),
  );
} catch (error) {
  failed = error instanceof ValidationError;
}
assert(failed, "title prompts longer than 120 characters should be rejected");

failed = false;
try {
  await parseCustomizeTitleRequest(
    jsonRequest("https://sideb.test/api/customize-title", { ...titleBody, lang: "jp" }),
  );
} catch (error) {
  failed = error instanceof ValidationError;
}
assert(failed, "language must be en or zh");

const coverBody = {
  albumTitle: "Last Train Gloss",
  persona: "Night Bus Regular",
  genreTags: ["city-pop", "late-night", "analog"],
  accentColor: "#2F486E",
  prompt: "wet asphalt and amber lamps",
};

const parsedCover = await parseCoverRequest(jsonRequest("https://sideb.test/api/cover", coverBody));
assert(parsedCover.accentColor === "#2F486E", "sleeve accent colors should be accepted");
assert(parsedCover.genreTags.length === 3, "genre tags should parse");

failed = false;
try {
  await parseCoverRequest(
    jsonRequest("https://sideb.test/api/cover", { ...coverBody, accentColor: "#FFFFFF" }),
  );
} catch (error) {
  failed = error instanceof ValidationError;
}
assert(failed, "unknown accent colors should be rejected");

failed = false;
try {
  await parseCoverRequest(
    jsonRequest("https://sideb.test/api/cover", { ...coverBody, prompt: "x".repeat(201) }),
  );
} catch (error) {
  failed = error instanceof ValidationError;
}
assert(failed, "cover prompts longer than 200 characters should be rejected");

assert(isSleeveAccent("#5B3E5E"), "charcoal plum should be a sleeve accent");
assert(!isSleeveAccent("#000000"), "random colors should not be sleeve accents");

const titles = sanitizeTitleSuggestions({
  titles: [
    { en: " After Hours Ink ", zh: " 深夜墨色 " },
    { en: "Platform Hymn", zh: "站台风琴" },
    { en: "Glass Kissa", zh: "玻璃喫茶" },
  ],
});
assert(titles[0].en === "After Hours Ink", "title suggestions should be trimmed");
assert(titles.length === 3, "exactly 3 title suggestions should remain");

failed = false;
try {
  sanitizeTitleSuggestions({ titles: [{ en: "Only One", zh: "一首" }] });
} catch (error) {
  failed = error instanceof Error;
}
assert(failed, "incomplete title suggestions should throw");

const fromB64 = await imageDataUrlFromOpenAI({
  data: [{ b64_json: "abc123" }],
  output_format: "jpeg",
});
assert(fromB64 === "data:image/jpeg;base64,abc123", "b64_json responses should become JPEG data URLs");

const originalFetch = globalThis.fetch;
globalThis.fetch = async () =>
  new Response(Uint8Array.from([0xff, 0xd8, 0xff]), {
    headers: { "Content-Type": "image/jpeg" },
  });
try {
  const fromUrl = await imageDataUrlFromOpenAI({
    data: [{ url: "https://example.com/sleeve.jpg" }],
  });
  assert(fromUrl.startsWith("data:image/jpeg;base64,"), "url responses should be fetched into a data URL");
} finally {
  globalThis.fetch = originalFetch;
}

const soloPrompt = readFileSync(new URL("../worker/openai.ts", import.meta.url), "utf8");
assert(
  soloPrompt.includes("explicitly echo or answer one specific Side A track"),
  "solo prompt should ask Side B notes to answer a Side A track",
);
const splitPrompt = readFileSync(new URL("../worker/split.ts", import.meta.url), "utf8");
assert(
  splitPrompt.includes("bridge one specific Side A song or mood with one specific Side B song"),
  "split prompt should ask hidden tracks to bridge both sides",
);

console.log("customize tests passed");
