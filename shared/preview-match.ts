import { foldHan } from "./han-fold.ts";

export type Storefront = "JP" | "US" | "HK" | "TW";

export interface ItunesTrack {
  wrapperType?: string;
  previewUrl?: string;
  artworkUrl100?: string;
  trackViewUrl?: string;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artistId?: number;
}

const KANA_RE = /[\u3040-\u309f\u30a0-\u30ff]/;
const HANZI_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const BANNED_LATIN = ["live", "instrumental", "karaoke", "cover", "piano", "remix"] as const;
const BANNED_CJK = ["ピアノ", "伴奏"] as const;
const TRAILING_BRACKET_RE = /\s*[\(\[\{][^\)\]\}]*[\)\]\}]\s*$/;
const SUFFIX_HINT_RE =
  /\b(remaster(?:ed)?|deluxe|edition|version|edit|mix|mono|stereo|explicit|bonus|anniversary|feat\.?|ft\.?|with|live|instrumental|karaoke|cover|piano|remix|single|ep)\b|ピアノ|伴奏|リマスター/i;

export function storefrontsForQuery(title: string, artist: string): [Storefront, Storefront] {
  const query = `${title} ${artist}`;
  if (KANA_RE.test(query)) return ["JP", "US"];
  if (HANZI_RE.test(query)) return ["HK", "TW"];
  return ["US", "JP"];
}

export function normalizePreviewField(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
}

export function previewCacheMaterial(title: string, artist: string, lang: string): string {
  return `v2|${title.toLowerCase()}|${artist.toLowerCase()}|${lang}`;
}

function stripBracketedSuffixes(value: string): string {
  let current = value.trim();
  for (let i = 0; i < 4; i += 1) {
    const match = current.match(TRAILING_BRACKET_RE);
    if (!match || match.index === undefined) break;
    const inner = match[0];
    const next = current.slice(0, match.index).trim();
    if (!next) break;
    if (!SUFFIX_HINT_RE.test(inner) && inner.replace(/[^\p{L}\p{N}]+/gu, "").length > 8) {
      break;
    }
    current = next;
  }
  return current;
}

export function normalizeForCompare(value: string): string {
  return foldHan(
    stripBracketedSuffixes(value)
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function diceCoefficient(left: string, right: string): number {
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.length < 2 || right.length < 2) return left === right ? 1 : 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < left.length - 1; i += 1) {
    const gram = left.slice(i, i + 2);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < right.length - 1; i += 1) {
    const gram = right.slice(i, i + 2);
    const available = counts.get(gram) ?? 0;
    if (available > 0) {
      overlap += 1;
      counts.set(gram, available - 1);
    }
  }
  return (2 * overlap) / (left.length - 1 + (right.length - 1));
}

function titleSimilarity(queryTitle: string, resultTitle: string): number {
  const query = normalizeForCompare(queryTitle);
  const result = normalizeForCompare(resultTitle);
  if (!query || !result) return 0;
  if (query === result) return 1;

  const dice = diceCoefficient(query.replace(/ /g, ""), result.replace(/ /g, ""));
  const queryTokens = query.split(" ");
  const resultTokens = result.split(" ");
  const extraTokens = resultTokens.filter((token) => !queryTokens.includes(token));
  let score = dice;
  if (result.startsWith(query) && extraTokens.length > 0) {
    score *= 0.82;
  }
  if (query.startsWith(result) && queryTokens.length > resultTokens.length) {
    score *= 0.9;
  }
  return Math.max(0, Math.min(1, score));
}

function containsCjk(value: string): boolean {
  return KANA_RE.test(value) || HANZI_RE.test(value);
}

function crossScriptArtist(queryArtist: string, resultArtist: string): boolean {
  return containsCjk(queryArtist) !== containsCjk(resultArtist);
}

export function looseArtistMatch(queryArtist: string, resultArtist: string): boolean {
  const query = normalizeForCompare(queryArtist);
  const result = normalizeForCompare(resultArtist);
  if (!query || !result) return false;
  if (query === result) return true;
  if (query.includes(result) || result.includes(query)) return true;

  const queryTokens = query.split(" ").filter((token) => token.length >= 2);
  const resultTokens = new Set(result.split(" ").filter((token) => token.length >= 2));
  const shared = queryTokens.filter((token) => resultTokens.has(token));
  if (shared.length > 0 && shared.length / Math.min(queryTokens.length, resultTokens.size || 1) >= 0.5) {
    return true;
  }

  if (containsCjk(queryArtist) !== containsCjk(resultArtist)) {
    return false;
  }

  if (containsCjk(query) && containsCjk(result)) {
    const compactQuery = query.replace(/ /g, "");
    const compactResult = result.replace(/ /g, "");
    if (compactQuery.length >= 2 && compactResult.includes(compactQuery)) return true;
    if (compactResult.length >= 2 && compactQuery.includes(compactResult)) return true;
  }

  return diceCoefficient(query.replace(/ /g, ""), result.replace(/ /g, "")) >= 0.72;
}

function hasBannedVariant(resultTitle: string, collectionName: string, queryTitle: string): boolean {
  const haystack = `${resultTitle} ${collectionName}`.toLowerCase();
  const query = queryTitle.toLowerCase();

  for (const word of BANNED_LATIN) {
    if (query.includes(word)) continue;
    const pattern = new RegExp(`\\b${word}\\b`, "i");
    if (pattern.test(haystack)) return true;
  }

  for (const word of BANNED_CJK) {
    if (queryTitle.includes(word)) continue;
    if (`${resultTitle} ${collectionName}`.includes(word)) return true;
  }

  return false;
}

function isHttpsUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

export function upgradeArtworkUrl(artworkUrl100: string | undefined): string {
  if (!artworkUrl100) return "";
  return artworkUrl100.replace("100x100bb", "600x600bb");
}

export interface ScoredPreview {
  previewUrl: string;
  artworkUrl: string;
  trackViewUrl: string;
  trackName: string;
  artistName: string;
  score: number;
}

const SCORE_THRESHOLD = 0.58;

export function pickBestPreview(
  results: ItunesTrack[],
  title: string,
  artist: string,
): ScoredPreview | null {
  let best: ScoredPreview | null = null;

  for (const track of results) {
    if (!isHttpsUrl(track.previewUrl) || !track.trackName || !track.artistName) continue;
    if (hasBannedVariant(track.trackName, track.collectionName ?? "", title)) continue;

    const titleScore = titleSimilarity(title, track.trackName);
    const artistMatched = looseArtistMatch(artist, track.artistName);
    const crossScript = crossScriptArtist(artist, track.artistName);
    const score = titleScore * 0.74 + (artistMatched || crossScript ? 0.26 : 0);
    if (titleScore < 0.46) continue;
    if (!artistMatched && !(crossScript && titleScore >= 0.9)) continue;
    if (score < SCORE_THRESHOLD) continue;

    if (!best || score > best.score) {
      best = {
        previewUrl: track.previewUrl,
        artworkUrl: upgradeArtworkUrl(track.artworkUrl100),
        trackViewUrl: isHttpsUrl(track.trackViewUrl) ? track.trackViewUrl : "",
        trackName: track.trackName,
        artistName: track.artistName,
        score,
      };
    }
  }

  return best;
}
