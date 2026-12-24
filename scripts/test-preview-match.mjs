import {
  pickBestPreview,
  storefrontsForQuery,
  upgradeArtworkUrl,
} from "../shared/preview-match.ts";
import { foldHan } from "../shared/han-fold.ts";
import { lookupItunesPreview } from "../shared/preview-lookup.ts";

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

assert(foldHan("特別的人") === "特别的人", "traditional titles should fold to simplified");

const plasticLoveCatalog = pickBestPreview(
  [
    {
      previewUrl: "https://example.com/plastic-karaoke.m4a",
      artworkUrl100: "https://example.com/100x100bb.jpg",
      trackViewUrl: "https://music.apple.com/us/album/plastic-karaoke",
      trackName: "Plastic Love (Karaoke)",
      artistName: "Mariya Takeuchi",
    },
    {
      previewUrl: "https://example.com/plastic-love.m4a",
      artworkUrl100: "https://example.com/100x100bb.jpg",
      trackViewUrl: "https://music.apple.com/us/album/plastic-love",
      trackName: "Plastic Love",
      artistName: "Mariya Takeuchi",
    },
  ],
  "Plastic Love",
  "Mariya Takeuchi",
);
assert(
  plasticLoveCatalog?.trackName === "Plastic Love",
  `expected original Plastic Love, got ${plasticLoveCatalog?.trackName}`,
);

const simplifiedChinese = pickBestPreview(
  [
    {
      previewUrl: "https://example.com/special.m4a",
      artworkUrl100: "https://example.com/100x100bb.jpg",
      trackViewUrl: "https://music.apple.com/hk/album/special",
      trackName: "特別的人",
      artistName: "方大同",
    },
    {
      previewUrl: "https://example.com/cover.m4a",
      trackViewUrl: "https://music.apple.com/hk/album/cover",
      trackName: "特別的人",
      artistName: "李瑩小熊",
    },
  ],
  "特别的人",
  "方大同",
);
assert(
  simplifiedChinese?.trackName === "特別的人" && simplifiedChinese.artistName === "方大同",
  "simplified queries should match traditional iTunes titles",
);

const plasticLoveLookup = await lookupItunesPreview("Plastic Love", "Mariya Takeuchi");
assert(
  plasticLoveLookup.result.found === true &&
    plasticLoveLookup.result.artistName.toLowerCase().includes("takeuchi"),
  `Plastic Love / Mariya Takeuchi should resolve, got ${JSON.stringify(plasticLoveLookup.result)}`,
);

const specialLookup = await lookupItunesPreview("特别的人", "方大同");
assert(
  specialLookup.result.found === true && specialLookup.result.artistName.includes("方大同"),
  `特别的人 / 方大同 should resolve, got ${JSON.stringify(specialLookup.result)}`,
);

console.log("preview-match tests passed");
