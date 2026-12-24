import {
  pickBestPreview,
  storefrontsForQuery,
  upgradeArtworkUrl,
} from "../worker/preview-match.ts";

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

assert(
  storefrontsForQuery("Luv(sic)", "Nujabes").join(",") === "US,JP",
  "latin queries should try US then JP",
);
assert(
  storefrontsForQuery("プラスチックラブ", "竹内まりや").join(",") === "JP,US",
  "kana queries should try JP then US",
);
assert(
  storefrontsForQuery("特別的人", "方大同").join(",") === "HK,TW",
  "hanzi queries should try HK then TW",
);

const nujabes = pickBestPreview(
  [
    {
      previewUrl: "https://example.com/pt2.m4a",
      artworkUrl100: "https://example.com/100x100bb.jpg",
      trackViewUrl: "https://music.apple.com/us/album/pt2",
      trackName: "Luv(sic), Pt. 2",
      artistName: "Nujabes",
    },
    {
      previewUrl: "https://example.com/luvsic.m4a",
      artworkUrl100: "https://example.com/100x100bb.jpg",
      trackViewUrl: "https://music.apple.com/us/album/luvsic",
      trackName: "Luv(sic)",
      artistName: "Nujabes",
    },
  ],
  "Luv(sic)",
  "Nujabes",
);
assert(nujabes?.trackName === "Luv(sic)", `expected Luv(sic), got ${nujabes?.trackName}`);

const coverRejected = pickBestPreview(
  [
    {
      previewUrl: "https://example.com/cover.m4a",
      trackViewUrl: "https://music.apple.com/us/album/cover",
      trackName: "Plastic Love (feat. Megan Shipman)",
      artistName: "Caitlin Myers",
    },
    {
      previewUrl: "https://example.com/other.m4a",
      trackViewUrl: "https://music.apple.com/us/album/other",
      trackName: "Plastic Love",
      artistName: "Friday Night Plans",
    },
  ],
  "Plastic Love",
  "Mariya Takeuchi",
);
assert(coverRejected === null, "same-title covers by other artists should be rejected");

const crossScript = pickBestPreview(
  [
    {
      previewUrl: "https://example.com/midnight.m4a",
      artworkUrl100: "https://example.com/100x100bb.jpg",
      trackViewUrl: "https://music.apple.com/jp/album/midnight",
      trackName: "Midnight Pretenders",
      artistName: "亜蘭知子",
    },
  ],
  "Midnight Pretenders",
  "Tomoko Aran",
);
assert(crossScript?.artistName === "亜蘭知子", "cross-script artist names should still match on title");

const liveRejected = pickBestPreview(
  [
    {
      previewUrl: "https://example.com/live.m4a",
      trackViewUrl: "https://music.apple.com/us/album/live",
      trackName: "Midnight Pretenders (Live)",
      artistName: "Tomoko Aran",
    },
  ],
  "Midnight Pretenders",
  "Tomoko Aran",
);
assert(liveRejected === null, "live versions should be filtered unless requested");

const liveRequested = pickBestPreview(
  [
    {
      previewUrl: "https://example.com/live.m4a",
      trackViewUrl: "https://music.apple.com/us/album/live",
      trackName: "Midnight Pretenders (Live)",
      artistName: "Tomoko Aran",
    },
  ],
  "Midnight Pretenders (Live)",
  "Tomoko Aran",
);
assert(liveRequested?.trackName.includes("Live"), "requested live titles should still match");

assert(
  upgradeArtworkUrl("https://example.com/100x100bb.jpg") === "https://example.com/600x600bb.jpg",
  "artwork should upgrade to 600x600bb",
);

console.log("preview-match tests passed");
