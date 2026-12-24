import type { PreviewHit, PreviewResponse } from "./press.ts";
import {
  looseArtistMatch,
  pickBestPreview,
  storefrontsForQuery,
  type ItunesTrack,
  type ScoredPreview,
} from "./preview-match.ts";

const MISS: PreviewResponse = { found: false };
const SONG_SEARCH_LIMIT = 15;
const ARTIST_SEARCH_LIMIT = 3;
const ARTIST_LOOKUP_LIMIT = 200;
const DEFAULT_TIMEOUT_MS = 4000;

export interface ItunesArtist {
  wrapperType?: string;
  artistId?: number;
  artistName?: string;
}

interface ItunesSearchResponse<T> {
  resultCount?: number;
  results?: T[];
}

export interface PreviewLookupOptions {
  timeoutMs?: number;
  headers?: HeadersInit;
  onUpstreamError?: (info: {
    endpoint: string;
    country: string;
    status?: number;
    message: string;
  }) => void;
}

export interface PreviewLookupOutcome {
  result: PreviewResponse;
  cacheable: boolean;
}

function isHttpsUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function toHit(match: ScoredPreview, country: string): PreviewHit {
  return {
    found: true,
    previewUrl: match.previewUrl,
    artworkUrl: match.artworkUrl,
    trackViewUrl: match.trackViewUrl,
    trackName: match.trackName,
    artistName: match.artistName,
    country,
  };
}

async function fetchItunesJson<T>(
  endpoint: URL,
  country: string,
  options: PreviewLookupOptions,
): Promise<T[] | null> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    const response = await fetch(endpoint, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: options.headers,
      cache: "no-store",
    });
    if (!response.ok) {
      options.onUpstreamError?.({
        endpoint: endpoint.pathname,
        country,
        status: response.status,
        message: `HTTP ${response.status}`,
      });
      return null;
    }
    const payload = (await response.json()) as ItunesSearchResponse<T>;
    return Array.isArray(payload.results) ? payload.results : [];
  } catch (error) {
    options.onUpstreamError?.({
      endpoint: endpoint.pathname,
      country,
      message: error instanceof Error ? error.message : "unknown",
    });
    return null;
  }
}

async function searchSongs(
  term: string,
  country: string,
  options: PreviewLookupOptions,
): Promise<ItunesTrack[] | null> {
  const endpoint = new URL("https://itunes.apple.com/search");
  endpoint.searchParams.set("term", term);
  endpoint.searchParams.set("media", "music");
  endpoint.searchParams.set("entity", "song");
  endpoint.searchParams.set("limit", String(SONG_SEARCH_LIMIT));
  endpoint.searchParams.set("country", country);
  return fetchItunesJson<ItunesTrack>(endpoint, country, options);
}

async function searchArtists(
  artist: string,
  country: string,
  options: PreviewLookupOptions,
): Promise<ItunesArtist[] | null> {
  const endpoint = new URL("https://itunes.apple.com/search");
  endpoint.searchParams.set("term", artist);
  endpoint.searchParams.set("media", "music");
  endpoint.searchParams.set("entity", "musicArtist");
  endpoint.searchParams.set("limit", String(ARTIST_SEARCH_LIMIT));
  endpoint.searchParams.set("country", country);
  return fetchItunesJson<ItunesArtist>(endpoint, country, options);
}

async function lookupArtistSongs(
  artistId: number,
  country: string,
  options: PreviewLookupOptions,
): Promise<ItunesTrack[] | null> {
  const endpoint = new URL("https://itunes.apple.com/lookup");
  endpoint.searchParams.set("id", String(artistId));
  endpoint.searchParams.set("entity", "song");
  endpoint.searchParams.set("limit", String(ARTIST_LOOKUP_LIMIT));
  endpoint.searchParams.set("country", country);
  return fetchItunesJson<ItunesTrack>(endpoint, country, options);
}

function artistCandidates(artists: ItunesArtist[], queryArtist: string): ItunesArtist[] {
  const named = artists.filter(
    (item) => item.artistId && item.artistName && looseArtistMatch(queryArtist, item.artistName),
  );
  if (named.length > 0) return named.slice(0, 2);
  return artists.filter((item) => item.artistId).slice(0, 1);
}

export async function lookupItunesPreview(
  title: string,
  artist: string,
  options: PreviewLookupOptions = {},
): Promise<PreviewLookupOutcome> {
  const term = `${title} ${artist}`.trim();
  const storefronts = storefrontsForQuery(title, artist);
  let sawSuccessfulResponse = false;

  for (const country of storefronts) {
    const results = await searchSongs(term, country, options);
    if (results === null) {
      return { result: MISS, cacheable: false };
    }
    sawSuccessfulResponse = true;
    const match = pickBestPreview(results, title, artist);
    if (match && isHttpsUrl(match.previewUrl)) {
      return { cacheable: true, result: toHit(match, country) };
    }
  }

  for (const country of storefronts) {
    const artists = await searchArtists(artist, country, options);
    if (artists === null) {
      return { result: MISS, cacheable: false };
    }
    sawSuccessfulResponse = true;
    for (const candidate of artistCandidates(artists, artist)) {
      if (!candidate.artistId) continue;
      const songs = await lookupArtistSongs(candidate.artistId, country, options);
      if (songs === null) {
        return { result: MISS, cacheable: false };
      }
      sawSuccessfulResponse = true;
      const match = pickBestPreview(songs, title, artist);
      if (match && isHttpsUrl(match.previewUrl)) {
        return { cacheable: true, result: toHit(match, country) };
      }
    }
  }

  return { result: MISS, cacheable: sawSuccessfulResponse };
}
