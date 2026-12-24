import { decodeInvite, encodeInvite, inviteFromPress } from "../shared/split.ts";
import { parseSplitRequest, ValidationError } from "../worker/validate.ts";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function jsonRequest(body, headers = {}) {
  return new Request("https://sideb.test/api/split", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const english = inviteFromPress({
  songs: [
    { title: "Midnight Pretenders", artist: "Tomoko Aran" },
    { title: "Sparkle", artist: "Tatsuro Yamashita" },
    { title: "Plastic Love", artist: "Mariya Takeuchi" },
  ],
  tone: "poetic",
  nickname: "Mika",
  snapshot: {
    persona_title: "Night Bus Regular",
    persona_title_zh: "夜巴士常客",
    album_title: "Last Train Gloss",
    album_title_zh: "末班车的光",
    pressing_no: "2048",
    accent_color: "#2E6F5E",
  },
});

const encodedEn = encodeInvite(english);
const decodedEn = decodeInvite(encodedEn);
assert(decodedEn?.n === "Mika", "English nickname should round-trip");
assert(decodedEn?.a[2][0] === "Plastic Love", "English songs should round-trip");
assert(decodedEn?.e === "Night Bus Regular", "English snapshot should round-trip");
assert(!encodedEn.includes("="), "Base64URL payload should omit padding");
assert(!encodedEn.includes("+") && !encodedEn.includes("/"), "payload should be Base64URL");

const chinese = inviteFromPress({
  songs: [
    { title: "特别的人", artist: "方大同" },
    { title: "富士山下", artist: "陈奕迅" },
    { title: "红豆", artist: "王菲" },
  ],
  tone: "roast",
  nickname: "小夜",
  snapshot: {
    persona_title: "Late Night Lyricist",
    persona_title_zh: "深夜填词人",
    album_title: "Harbor Aftertaste",
    album_title_zh: "港口余味",
    pressing_no: "3310",
    accent_color: "#8E3B46",
  },
});

const decodedZh = decodeInvite(encodeInvite(chinese));
assert(decodedZh?.n === "小夜", "Chinese nickname should round-trip");
assert(decodedZh?.a[0][0] === "特别的人", "Chinese titles should round-trip");
assert(decodedZh?.o === "r", "roast tone should round-trip");
assert(decodedZh?.z === "深夜填词人", "Chinese snapshot should round-trip");

const bulky = inviteFromPress({
  songs: [
    { title: "夜".repeat(80), artist: "歌".repeat(80) },
    { title: "曲".repeat(80), artist: "手".repeat(80) },
    { title: "声".repeat(80), artist: "碟".repeat(80) },
  ],
  tone: "poetic",
  nickname: "LongSnapshotName",
  snapshot: {
    persona_title: "P".repeat(160),
    persona_title_zh: "人".repeat(80),
    album_title: "A".repeat(160),
    album_title_zh: "专".repeat(80),
    pressing_no: "9999",
    accent_color: "#C86D2D",
  },
});
const bulkyEncoded = encodeInvite(bulky);
const bulkyDecoded = decodeInvite(bulkyEncoded);
assert(bulkyDecoded?.a[0][0] === "夜".repeat(80), "songs should survive snapshot stripping");
assert(!bulkyDecoded?.e && !bulkyDecoded?.l, "optional snapshot fields should be dropped when payload is too long");
assert(Boolean(bulkyEncoded), "stripped invite should still encode");

assert(decodeInvite("%%%") === null, "malformed payload should return null");
assert(decodeInvite(encodedEn.slice(0, 12)) === null, "truncated payload should return null");
assert(decodeInvite("") === null, "empty payload should return null");

const unknownVersion = Buffer.from(
  JSON.stringify({
    v: 2,
    o: "p",
    a: [
      ["A", "B"],
      ["C", "D"],
      ["E", "F"],
    ],
  }),
  "utf8",
)
  .toString("base64url");
assert(decodeInvite(unknownVersion) === null, "unknown version should return null");

const twoSongs = btoa(
  JSON.stringify({
    v: 1,
    o: "p",
    a: [
      ["A", "B"],
      ["C", "D"],
    ],
  }),
)
  .replace(/\+/g, "-")
  .replace(/\//g, "_")
  .replace(/=+$/g, "");
assert(decodeInvite(twoSongs) === null, "invalid song array should return null");

const dirty = decodeInvite(
  encodeInvite(
    inviteFromPress({
      songs: [
        { title: "Hello\u0000World", artist: "Artist" },
        { title: "Two", artist: "Two" },
        { title: "Three", artist: "Three" },
      ],
      tone: "poetic",
      nickname: "Nick\u0007NameTooLongXXXX",
    }),
  ),
);
assert(dirty?.a[0][0] === "HelloWorld", "control characters should be stripped from songs");
assert((dirty?.n ?? "").length <= 16, "nickname should be clipped to 16 characters");

const validBody = {
  a: {
    name: "Mika",
    songs: [
      { title: "Midnight Pretenders", artist: "Tomoko Aran" },
      { title: "Sparkle", artist: "Tatsuro Yamashita" },
      { title: "Plastic Love", artist: "Mariya Takeuchi" },
    ],
  },
  b: {
    songs: [
      { title: "Skinny Love", artist: "Bon Iver" },
      { title: "Space Song", artist: "Beach House" },
      { title: "Motion Sickness", artist: "Phoebe Bridgers" },
    ],
  },
  tone: "poetic",
};

const parsed = await parseSplitRequest(jsonRequest(validBody));
assert(parsed.a.name === "Mika", "optional Side A name should parse");
assert(parsed.b.name === undefined, "missing Side B name should stay optional");
assert(parsed.a.songs.length === 3 && parsed.b.songs.length === 3, "both sides need 3 songs");
assert(parsed.tone === "poetic", "tone should parse");

let failed = false;
try {
  await parseSplitRequest(
    jsonRequest({
      ...validBody,
      b: { songs: validBody.b.songs.slice(0, 2) },
    }),
  );
} catch (error) {
  failed = error instanceof ValidationError;
}
assert(failed, "Side B must include exactly 3 songs");

failed = false;
try {
  await parseSplitRequest(jsonRequest({ ...validBody, tone: "spicy" }));
} catch (error) {
  failed = error instanceof ValidationError;
}
assert(failed, "tone must be roast or poetic");

failed = false;
try {
  await parseSplitRequest(jsonRequest({ ...validBody, a: { ...validBody.a, name: "x".repeat(17) } }));
} catch (error) {
  failed = error instanceof ValidationError;
}
assert(failed, "names longer than 16 characters should be rejected");

failed = false;
try {
  await parseSplitRequest(jsonRequest("x".repeat(9000)));
} catch (error) {
  failed = error instanceof ValidationError;
}
assert(failed, "oversized split bodies should be rejected");

console.log("split tests passed");
