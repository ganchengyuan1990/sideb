export function spotifySearchUrl(title: string, artist: string): string {
  const query = `${title} ${artist}`.trim();
  return `https://open.spotify.com/search/${encodeURIComponent(query)}`;
}

export function youtubeSearchUrl(title: string, artist: string): string {
  const query = `${title} ${artist}`.trim();
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}
