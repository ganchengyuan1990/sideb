# SideB

**The hidden side of your playlist.**  
SideB is a late-night AI music-persona record store. Enter three songs on repeat, press a vinyl, and get a persona, liner notes, and three hidden-gem tracks.

This app is built for **Cloudflare Workers with Static Assets**: the Worker serves the Vite React frontend from `dist/` and handles `POST /api/press`, `POST /api/split`, `POST /api/customize-title`, `POST /api/cover`, plus `GET /api/preview`.

## Stack

- Vite + React + TypeScript
- Cloudflare Worker BFF (`wrangler.jsonc`)
- OpenAI `gpt-4o-mini` with Structured Outputs
- Client-side 1080×1080 poster export (`<canvas>`)
- Record shelf in `localStorage`

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars
```

Put your OpenAI key in `.dev.vars`:

```bash
OPENAI_API_KEY=sk-...
```

Then start the UI and Worker together:

```bash
npm run dev
```

- Frontend: [http://127.0.0.1:5173](http://127.0.0.1:5173)
- Worker API: [http://127.0.0.1:8787/api/press](http://127.0.0.1:8787/api/press)

Vite proxies `/api/*` to the local Worker.

## Typecheck and build

```bash
npm run typecheck
npm run build
```

`npm run build` writes the SPA to `dist/`. Wrangler serves that directory as static assets.

## Deploy to Cloudflare Workers

1. Log in to Cloudflare:

```bash
npx wrangler login
```

2. Store the OpenAI key as a Worker secret:

```bash
npx wrangler secret put OPENAI_API_KEY
```

3. Deploy:

```bash
npm run deploy
```

`wrangler.jsonc` is configured so:

- `assets.directory` serves `./dist/`
- `assets.run_worker_first` sends `/api/*` to the Worker
- `POST /api/press` calls OpenAI, caches by normalized songs + tone, and rate-limits per IP
- `POST /api/split` presses a two-player Split 7″ from Side A and Side B, caches by tone + both tracklists, and shares the press rate limit
- Invite links live in the URL hash (`/#a=…`, `/#ab=…&b=…`) so a shared Split 7″ needs no database
- `POST /api/customize-title` asks `gpt-4o-mini` for 3 bilingual album-title options and rate-limits per IP
- `POST /api/cover` prints a text-free 1:1 sleeve with the current OpenAI Image API (`gpt-image-2.6-flare`, JPEG, low quality) and caps each IP at 3 requests per minute
- `GET /api/preview` looks up a 30-second Apple Music preview, caches hits/misses, and uses a separate per-IP rate limit
- `previews` declares a separate rate-limit namespace so Workers Builds can publish branch Previews without sharing production counters

## API

`POST /api/press`

```json
{
  "songs": [
    { "title": "Midnight Pretenders", "artist": "Tomoko Aran" },
    { "title": "Sparkle", "artist": "Tatsuro Yamashita" },
    { "title": "Plastic Love", "artist": "Mariya Takeuchi" }
  ],
  "tone": "poetic"
}
```

`tone` is `roast` or `poetic`.

The Worker returns persona titles in English and Chinese, fictional album titles in English and Chinese (`album_title`, `album_title_zh`), pressing number, bilingual genre tags, accent color, bilingual reviews, and three hidden gems with Spotify and YouTube search URLs. Older shelf records without `album_title_zh` still display using `album_title`.

`POST /api/split`

```json
{
  "a": {
    "name": "Mika",
    "songs": [
      { "title": "Midnight Pretenders", "artist": "Tomoko Aran" },
      { "title": "Sparkle", "artist": "Tatsuro Yamashita" },
      { "title": "Plastic Love", "artist": "Mariya Takeuchi" }
    ]
  },
  "b": {
    "name": "Ken",
    "songs": [
      { "title": "Skinny Love", "artist": "Bon Iver" },
      { "title": "Space Song", "artist": "Beach House" },
      { "title": "Motion Sickness", "artist": "Phoebe Bridgers" }
    ]
  },
  "tone": "poetic"
}
```

The Worker returns a compatibility score, bilingual relationship title, split album title, joint review, poster hook, and 1–2 shared hidden gems with Spotify and YouTube search URLs. Nicknames are optional and are not part of the cache key.

Invite a friend with `/#a=<payload>`. After Side B is pressed, `/#ab=<payloadA>&b=<payloadB>` reopens the same Split 7″.

`POST /api/customize-title`

```json
{
  "songs": [
    { "title": "Midnight Pretenders", "artist": "Tomoko Aran" },
    { "title": "Sparkle", "artist": "Tatsuro Yamashita" },
    { "title": "Plastic Love", "artist": "Mariya Takeuchi" }
  ],
  "persona": "Night Bus Regular",
  "currentTitle": "Last Train Gloss",
  "prompt": "rain on the last train",
  "lang": "en"
}
```

Returns `{ titles: [{ en, zh }, { en, zh }, { en, zh }] }`. `prompt` is optional and capped at 120 characters.

`POST /api/cover`

```json
{
  "albumTitle": "Last Train Gloss",
  "persona": "Night Bus Regular",
  "genreTags": ["city-pop", "late-night", "analog"],
  "accentColor": "#C86D2D",
  "prompt": "wet asphalt and amber lamps"
}
```

Returns `{ imageDataUrl: "data:image/jpeg;base64,..." }`. `prompt` is optional and capped at 200 characters. Local photo uploads never leave the browser.

`GET /api/preview?title=<song>&artist=<artist>&lang=en|zh`

Looks up a 30-second preview through the iTunes Search API. Japanese queries try the JP then US storefronts, Hanzi queries try HK then TW, and other queries try US then JP. If a storefront search only returns covers, SideB falls back to the artist's catalog. Hits return `{ found: true, previewUrl, artworkUrl, trackViewUrl, trackName, artistName, country }`. Misses, timeouts, and invalid params return `{ found: false }`. The browser also retries the same iTunes lookup directly if `/api/preview` misses, so previews still work when Apple blocks a Worker egress IP.
