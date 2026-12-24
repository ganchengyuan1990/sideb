import type { PressResult, SongInput } from "../shared/press";
import type { SplitResult } from "../shared/split";
import { loadPosterImage } from "./cover";
import { albumTitle, genreTags, personaTitle, relationTitle, reviewText, splitAlbumTitle, splitHook } from "./display";
import { copy, type Lang } from "./i18n";

const SIZE = 1080;
const BRAND_RIGHT = 1016;
const BRAND_MAX_WIDTH = 420;
const X_LIMIT = 280;
const X_URL_WEIGHT = 23;
const X_COMFORT_LIMIT = 260;

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;
const NO_LINE_START = /^[，。、！？；：,.!?;:）)」』】》〉…—～·]/;
const NO_LINE_END = /[（(「『【《〈]$/;

function hasCjk(text: string): boolean {
  return CJK_RE.test(text);
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const source = text.replace(/\s+/g, " ").trim();
  if (!source) return [];

  const lines: string[] = [];
  let current = "";

  const pushLine = (line: string) => {
    const trimmed = line.trim();
    if (trimmed) lines.push(trimmed);
  };

  const fits = (value: string) => ctx.measureText(value).width <= maxWidth;

  const breakLongToken = (token: string) => {
    let chunk = current;
    for (const char of token) {
      const next = chunk + char;
      if (chunk && !fits(next)) {
        pushLine(chunk);
        chunk = char;
        if (lines.length >= maxLines) {
          current = chunk;
          return;
        }
      } else {
        chunk = next;
      }
    }
    current = chunk;
  };

  if (hasCjk(source)) {
    const chars = [...source];
    for (let i = 0; i < chars.length; i += 1) {
      const char = chars[i];
      const next = current + char;
      if (!current || fits(next)) {
        current = next;
        continue;
      }

      if (NO_LINE_START.test(char) && current) {
        current += char;
        continue;
      }

      if (NO_LINE_END.test(current) && current.length > 1) {
        const opener = current.slice(-1);
        pushLine(current.slice(0, -1));
        current = opener + char;
      } else {
        pushLine(current);
        current = char === " " ? "" : char;
      }

      if (lines.length >= maxLines) break;
    }
  } else {
    const words = source.split(" ");
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      if (fits(next)) {
        current = next;
        continue;
      }
      if (current) pushLine(current);
      current = "";
      if (lines.length >= maxLines) break;
      if (fits(word)) {
        current = word;
      } else {
        breakLongToken(word);
      }
      if (lines.length >= maxLines) break;
    }
  }

  if (current && lines.length < maxLines) pushLine(current);

  if (lines.length === maxLines) {
    const consumed = lines.join(hasCjk(source) ? "" : " ");
    const leftover = hasCjk(source)
      ? source.replace(/\s+/g, "").length > lines.join("").replace(/\s+/g, "").length
      : consumed.length < source.length;
    if (leftover) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] = `${last.replace(/[，。、,.!?;:…]+$/, "")}…`;
    }
  }

  return lines.slice(0, maxLines);
}

function drawWrapped(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
): number {
  const lines = wrapLines(ctx, text, maxWidth, maxLines);
  lines.forEach((line, index) => {
    ctx.fillText(line, x, y + index * lineHeight);
  });
  return y + Math.max(lines.length, 1) * lineHeight;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawVinyl(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  accent: string,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#12100e";
  ctx.fill();

  for (let r = radius - 6; r > radius * 0.34; r -= 3.2) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = r % 9 < 3.2 ? "rgba(239,230,213,0.07)" : "rgba(255,255,255,0.028)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const sheen = ctx.createConicGradient(-0.7, cx, cy);
  sheen.addColorStop(0, "rgba(255,255,255,0)");
  sheen.addColorStop(0.12, "rgba(255,255,255,0.16)");
  sheen.addColorStop(0.2, "rgba(255,255,255,0)");
  sheen.addColorStop(0.55, "rgba(255,255,255,0.05)");
  sheen.addColorStop(0.62, "rgba(255,255,255,0)");
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = sheen;
  ctx.fill();

  const labelR = radius * 0.31;
  ctx.beginPath();
  ctx.arc(cx, cy, labelR + 8, 0, Math.PI * 2);
  ctx.fillStyle = "#1b1714";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, labelR, 0, Math.PI * 2);
  ctx.fillStyle = "#EFE6D5";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, labelR, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, labelR, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(27,23,20,0.28)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fillStyle = "#0c0b0a";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(239,230,213,0.18)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function hexToRgb(hex: string): [number, number, number] | null {
  const cleaned = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return [
    Number.parseInt(cleaned.slice(0, 2), 16),
    Number.parseInt(cleaned.slice(2, 4), 16),
    Number.parseInt(cleaned.slice(4, 6), 16),
  ];
}

function posterInk(accent: string): string {
  const rgb = hexToRgb(accent);
  if (!rgb) return "#EFE6D5";
  const [r, g, b] = rgb;
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (luminance >= 0.38) return accent;
  const mix = (channel: number, cream: number) => Math.round(channel * 0.42 + cream * 0.58);
  const next = [mix(r, 239), mix(g, 230), mix(b, 213)]
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("");
  return `#${next}`;
}

function clipToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

function fitPosterHost(
  ctx: CanvasRenderingContext2D,
  host: string,
): { text: string; size: number; width: number } {
  for (let size = 14; size >= 10; size -= 1) {
    ctx.font = `400 ${size}px 'IBM Plex Mono', 'Noto Sans SC', sans-serif`;
    const width = ctx.measureText(host).width;
    if (width <= BRAND_MAX_WIDTH) return { text: host, size, width };
  }

  ctx.font = "400 10px 'IBM Plex Mono', 'Noto Sans SC', sans-serif";
  const text = clipToWidth(ctx, host, BRAND_MAX_WIDTH);
  return { text, size: 10, width: ctx.measureText(text).width };
}

function xCharWeight(code: number): number {
  if (
    code <= 4351 ||
    (code >= 8192 && code <= 8205) ||
    (code >= 8208 && code <= 8223) ||
    (code >= 8242 && code <= 8247)
  ) {
    return 1;
  }
  return 2;
}

function xWeightedLength(text: string): number {
  let total = 0;
  for (const char of text) {
    total += xCharWeight(char.codePointAt(0) ?? 0);
  }
  return total;
}

function ellipsizeWeighted(text: string, maxWeight: number): string {
  if (xWeightedLength(text) <= maxWeight) return text;
  const ellipsis = "…";
  const budget = Math.max(0, maxWeight - xWeightedLength(ellipsis));
  let clipped = "";
  let used = 0;
  for (const char of text) {
    const next = used + xCharWeight(char.codePointAt(0) ?? 0);
    if (next > budget) break;
    clipped += char;
    used = next;
  }
  return `${clipped.trimEnd()}${ellipsis}`;
}

function fitShareText(lead: string, persona: string, album: string, pressing: string): string {
  const compose = (nextPersona: string, nextAlbum: string) =>
    `${lead}: ${nextPersona} — "${nextAlbum}" (${pressing}). #SideB`;

  const budget = X_COMFORT_LIMIT - 1 - X_URL_WEIGHT;
  let nextPersona = persona;
  let nextAlbum = album;
  let text = compose(nextPersona, nextAlbum);
  if (xWeightedLength(text) <= budget) return text;

  const albumOver = xWeightedLength(text) - budget;
  nextAlbum = ellipsizeWeighted(album, Math.max(8, xWeightedLength(album) - albumOver));
  text = compose(nextPersona, nextAlbum);
  if (xWeightedLength(text) <= budget) return text;

  const personaOver = xWeightedLength(text) - budget;
  nextPersona = ellipsizeWeighted(persona, Math.max(8, xWeightedLength(persona) - personaOver));
  text = compose(nextPersona, nextAlbum);
  if (xWeightedLength(text) <= budget && xWeightedLength(text) + 1 + X_URL_WEIGHT <= X_LIMIT) {
    return text;
  }

  return ellipsizeWeighted(text, budget);
}

function openShareIntent(intentUrl: string) {
  const popup = window.open(intentUrl, "_blank");
  if (popup) {
    popup.opener = null;
    return;
  }
  window.location.assign(intentUrl);
}

async function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  src: string,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const image = await loadPosterImage(src);
  const sourceWidth = "naturalWidth" in image ? image.naturalWidth : image.width;
  const sourceHeight = "naturalHeight" in image ? image.naturalHeight : image.height;
  const side = Math.min(sourceWidth, sourceHeight);
  const sx = (sourceWidth - side) / 2;
  const sy = (sourceHeight - side) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.drawImage(image, sx, sy, side, side, x, y, w, h);
  ctx.restore();
  if ("close" in image && typeof image.close === "function") image.close();
}

function paintPaper(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = "rgba(90, 70, 48, 0.045)";
  for (let i = 0; i < 1400; i += 1) {
    ctx.fillRect(x + Math.random() * w, y + Math.random() * h, 1.1, 1.1);
  }
  ctx.restore();
}

export async function renderPoster(options: {
  result: PressResult;
  songs: SongInput[];
  lang: Lang;
  coverImage?: string | null;
}): Promise<Blob> {
  await document.fonts.ready;

  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");

  const { result, songs, lang, coverImage } = options;
  const t = copy[lang];
  const review = reviewText(result, lang);
  const persona = personaTitle(result, lang);
  const album = albumTitle(result, lang);
  const tags = genreTags(result, lang);
  const serif = lang === "zh" ? "'Noto Serif SC', 'Noto Serif JP', serif" : "'Cormorant Garamond', serif";
  const sans = lang === "zh" ? "'Noto Sans SC', 'Noto Serif JP', sans-serif" : "Outfit, sans-serif";

  ctx.fillStyle = "#12100E";
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = "rgba(239,230,213,0.035)";
  for (let i = 0; i < 1800; i += 1) {
    ctx.fillRect(Math.random() * SIZE, Math.random() * SIZE, 1.2, 1.2);
  }

  const sleeveX = 64;
  const sleeveY = 56;
  const sleeveW = 528;
  const sleeveH = 528;
  const vinylCx = 748;
  const vinylCy = 320;
  const vinylR = 228;

  drawVinyl(ctx, vinylCx, vinylCy, vinylR, result.accent_color);

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.42)";
  ctx.shadowBlur = 36;
  ctx.shadowOffsetX = 18;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = "#EFE6D5";
  ctx.fillRect(sleeveX, sleeveY, sleeveW, sleeveH);
  ctx.restore();

  ctx.fillStyle = "#EFE6D5";
  ctx.fillRect(sleeveX, sleeveY, sleeveW, sleeveH);
  if (coverImage) {
    try {
      await drawCoverImage(ctx, coverImage, sleeveX, sleeveY, sleeveW, sleeveH);
      ctx.fillStyle = "rgba(18,16,14,0.42)";
      ctx.fillRect(sleeveX, sleeveY, sleeveW, sleeveH);
    } catch {
      paintPaper(ctx, sleeveX, sleeveY, sleeveW, sleeveH);
    }
  } else {
    paintPaper(ctx, sleeveX, sleeveY, sleeveW, sleeveH);
  }

  ctx.fillStyle = result.accent_color;
  ctx.globalAlpha = coverImage ? 0.78 : 1;
  ctx.fillRect(sleeveX + sleeveW - 168, sleeveY, 168, sleeveH);
  ctx.globalAlpha = 1;

  ctx.fillStyle = "#1B1714";
  ctx.fillRect(sleeveX, sleeveY, 46, sleeveH);
  ctx.save();
  ctx.translate(sleeveX + 28, sleeveY + sleeveH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = "#D9A441";
  ctx.font = "500 15px 'Noto Serif JP', serif";
  ctx.textAlign = "center";
  ctx.fillText("深夜放送  ·  SIDE B", 0, 5);
  ctx.restore();

  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 2;
  ctx.strokeRect(sleeveX + 1, sleeveY + 1, sleeveW - 2, sleeveH - 2);

  ctx.fillStyle = coverImage ? "#FFF8EE" : "#1B1714";
  ctx.textAlign = "left";
  ctx.font = `700 68px ${serif}`;
  ctx.fillText("SIDE B", sleeveX + 72, sleeveY + 268);
  ctx.font = "500 20px 'IBM Plex Mono', monospace";
  ctx.fillStyle = coverImage ? "rgba(239,230,213,0.86)" : "#5b5148";
  const pressingLabel =
    lang === "zh" ? `编号 #${result.pressing_no}` : `PRESSING #${result.pressing_no}`;
  ctx.fillText(pressingLabel, sleeveX + 74, sleeveY + 308);
  ctx.fillStyle = coverImage ? "rgba(239,230,213,0.86)" : "#1B1714";
  ctx.fillRect(sleeveX + 74, sleeveY + 328, 118, 2);

  ctx.fillStyle = coverImage ? "rgba(239,230,213,0.9)" : "#5b5148";
  ctx.font = `500 18px ${sans}`;
  const sleeveAlbum = album.length > 28 ? `${album.slice(0, 27)}…` : album;
  ctx.fillText(sleeveAlbum, sleeveX + 74, sleeveY + 368);

  let cursorY = 628;
  ctx.fillStyle = "#EFE6D5";
  ctx.font = `600 44px ${serif}`;
  cursorY = drawWrapped(ctx, persona, 64, cursorY, 952, 50, 2);

  ctx.fillStyle = posterInk(result.accent_color);
  ctx.font = `500 20px ${lang === "zh" ? sans : "'IBM Plex Mono', monospace"}`;
  cursorY = drawWrapped(ctx, album, 64, cursorY + 8, 952, 28, 2) + 10;

  let pillX = 64;
  const pillY = cursorY;
  ctx.font = "500 14px 'IBM Plex Mono', 'Noto Sans SC', sans-serif";
  tags.slice(0, 3).forEach((tag) => {
    const label = lang === "zh" ? tag : tag.toUpperCase();
    const width = ctx.measureText(label).width + 24;
    roundRect(ctx, pillX, pillY, width, 30, 15);
    ctx.strokeStyle = "rgba(239,230,213,0.22)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#d8cbb8";
    ctx.fillText(label, pillX + 12, pillY + 20);
    pillX += width + 10;
  });

  cursorY = pillY + 58;
  ctx.fillStyle = "#d8cbb8";
  ctx.font = `400 24px ${sans}`;
  cursorY = drawWrapped(ctx, review, 64, cursorY, 952, 34, 4) + 18;

  const hostMark = fitPosterHost(ctx, window.location.host);
  const colW = 430;
  const leftX = 64;
  const rightX = 548;
  ctx.fillStyle = "#D9A441";
  ctx.font = "500 14px 'IBM Plex Mono', 'Noto Sans SC', sans-serif";
  ctx.fillText(t.posterSideA, leftX, cursorY);
  ctx.fillText(t.posterSideB, rightX, cursorY);
  ctx.fillStyle = "#EFE6D5";
  ctx.font = `400 18px ${sans}`;
  songs.forEach((song, index) => {
    const line = `${String(index + 1).padStart(2, "0")}  ${song.title} — ${song.artist}`;
    ctx.fillText(clipToWidth(ctx, line, colW), leftX, cursorY + 28 + index * 24);
  });
  result.hidden_gems.forEach((gem, index) => {
    const line = `${String(index + 4).padStart(2, "0")}  ${gem.title} — ${gem.artist}`;
    ctx.fillText(clipToWidth(ctx, line, colW), rightX, cursorY + 28 + index * 24);
  });

  ctx.fillStyle = "#D9A441";
  ctx.font = "600 26px 'Cormorant Garamond', serif";
  ctx.textAlign = "right";
  ctx.fillText("SideB", BRAND_RIGHT, 1008);
  ctx.fillStyle = "#8d8174";
  ctx.font = "400 14px 'IBM Plex Mono', 'Noto Sans SC', sans-serif";
  ctx.fillText(t.posterStamp, BRAND_RIGHT, 1032);
  ctx.font = `400 ${hostMark.size}px 'IBM Plex Mono', 'Noto Sans SC', sans-serif`;
  ctx.fillText(hostMark.text, BRAND_RIGHT, 1052);
  ctx.textAlign = "left";

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not export poster");
  return blob;
}

export function downloadPoster(blob: Blob, pressingNo: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `sideb-pressing-${pressingNo}.png`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function shareIntentUrl(result: PressResult, lang: Lang): string {
  const t = copy[lang];
  const persona = personaTitle(result, lang);
  const album = albumTitle(result, lang);
  const pressing = lang === "zh" ? `编号 #${result.pressing_no}` : `Pressing #${result.pressing_no}`;
  const text = fitShareText(t.shareLead, persona, album, pressing);
  const params = new URLSearchParams({
    text,
    url: window.location.origin,
  });
  return `https://x.com/intent/post?${params.toString()}`;
}

export function shareOnX(result: PressResult, lang: Lang) {
  openShareIntent(shareIntentUrl(result, lang));
}

function drawSplitVinyl(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  accentA: string,
  accentB: string,
  score: number,
) {
  drawVinyl(ctx, cx, cy, radius, accentB);

  const labelR = radius * 0.31;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, labelR, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = accentA;
  ctx.fillRect(cx - labelR, cy - labelR, labelR, labelR * 2);
  ctx.fillStyle = accentB;
  ctx.fillRect(cx, cy - labelR, labelR, labelR * 2);
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, labelR, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(27,23,20,0.28)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#EFE6D5";
  ctx.font = "700 42px 'Cormorant Garamond', serif";
  ctx.textAlign = "center";
  ctx.fillText(`${score}%`, cx, cy + 8);
  ctx.font = "500 11px 'IBM Plex Mono', monospace";
  ctx.fillText("A", cx - labelR * 0.48, cy + labelR * 0.62);
  ctx.fillText("B", cx + labelR * 0.48, cy + labelR * 0.62);

  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fillStyle = "#0c0b0a";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(239,230,213,0.18)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textAlign = "left";
}

export async function renderSplitPoster(options: {
  result: SplitResult;
  songsA: SongInput[];
  songsB: SongInput[];
  nameA: string;
  nameB: string;
  accentA: string;
  lang: Lang;
  coverImage?: string | null;
}): Promise<Blob> {
  await document.fonts.ready;

  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");

  const { result, songsA, songsB, nameA, nameB, accentA, lang, coverImage } = options;
  const t = copy[lang];
  const relation = relationTitle(result, lang);
  const album = splitAlbumTitle(result, lang);
  const hook = splitHook(result, lang);
  const serif = lang === "zh" ? "'Noto Serif SC', 'Noto Serif JP', serif" : "'Cormorant Garamond', serif";
  const sans = lang === "zh" ? "'Noto Sans SC', 'Noto Serif JP', sans-serif" : "Outfit, sans-serif";

  ctx.fillStyle = "#12100E";
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = "rgba(239,230,213,0.035)";
  for (let i = 0; i < 1800; i += 1) {
    ctx.fillRect(Math.random() * SIZE, Math.random() * SIZE, 1.2, 1.2);
  }
  paintPaper(ctx, 0, 0, SIZE, SIZE);

  ctx.fillStyle = "#D9A441";
  ctx.font = "500 18px 'IBM Plex Mono', 'Noto Sans SC', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(t.splitPosterHeader, SIZE / 2, 58);
  ctx.fillStyle = "#EFE6D5";
  ctx.font = `500 22px ${sans}`;
  ctx.fillText(clipToWidth(ctx, `${nameA}  ×  ${nameB}`, 920), SIZE / 2, 92);

  if (coverImage) {
    const sleeveX = 318;
    const sleeveY = 118;
    const sleeveS = 280;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.42)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = "#EFE6D5";
    ctx.fillRect(sleeveX, sleeveY, sleeveS, sleeveS);
    ctx.restore();
    try {
      await drawCoverImage(ctx, coverImage, sleeveX, sleeveY, sleeveS, sleeveS);
      ctx.fillStyle = "rgba(18,16,14,0.28)";
      ctx.fillRect(sleeveX, sleeveY, sleeveS, sleeveS);
    } catch {
      paintPaper(ctx, sleeveX, sleeveY, sleeveS, sleeveS);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 2;
    ctx.strokeRect(sleeveX + 1, sleeveY + 1, sleeveS - 2, sleeveS - 2);
    drawSplitVinyl(ctx, SIZE / 2 + 168, 318, 168, accentA, result.accent_color, result.compatibility_score);
  } else {
    drawSplitVinyl(ctx, SIZE / 2, 318, 196, accentA, result.accent_color, result.compatibility_score);
  }

  ctx.fillStyle = "#EFE6D5";
  ctx.font = `600 48px ${serif}`;
  const relationLines = wrapLines(ctx, relation, 920, 2);
  relationLines.forEach((line, index) => {
    ctx.fillText(line, SIZE / 2, 560 + index * 52);
  });

  let cursorY = 560 + Math.max(relationLines.length, 1) * 52 + 8;
  ctx.fillStyle = posterInk(result.accent_color);
  ctx.font = `500 22px ${sans}`;
  ctx.fillText(clipToWidth(ctx, album, 920), SIZE / 2, cursorY);
  cursorY += 32;
  ctx.fillStyle = "#8d8174";
  ctx.font = "500 16px 'IBM Plex Mono', 'Noto Sans SC', sans-serif";
  const pressingLabel = lang === "zh" ? `编号 #${result.pressing_no}` : `PRESSING #${result.pressing_no}`;
  ctx.fillText(pressingLabel, SIZE / 2, cursorY);

  cursorY += 42;
  ctx.fillStyle = "#d8cbb8";
  ctx.font = `italic 500 24px ${serif}`;
  const quote = `"${hook}"`;
  const quoteLines = wrapLines(ctx, quote, 860, 2);
  quoteLines.forEach((line, index) => {
    ctx.fillText(line, SIZE / 2, cursorY + index * 32);
  });
  cursorY += Math.max(quoteLines.length, 1) * 32 + 28;

  ctx.textAlign = "left";
  const colW = 430;
  const leftX = 72;
  const rightX = 578;
  ctx.fillStyle = "#D9A441";
  ctx.font = "500 14px 'IBM Plex Mono', 'Noto Sans SC', sans-serif";
  ctx.fillText(t.sideA, leftX, cursorY);
  ctx.fillText(t.sideB, rightX, cursorY);
  ctx.fillStyle = "#EFE6D5";
  ctx.font = `400 18px ${sans}`;
  songsA.forEach((song, index) => {
    const line = `${String(index + 1).padStart(2, "0")}  ${song.title} — ${song.artist}`;
    ctx.fillText(clipToWidth(ctx, line, colW), leftX, cursorY + 30 + index * 26);
  });
  songsB.forEach((song, index) => {
    const line = `${String(index + 4).padStart(2, "0")}  ${song.title} — ${song.artist}`;
    ctx.fillText(clipToWidth(ctx, line, colW), rightX, cursorY + 30 + index * 26);
  });
  if (result.shared_gems.length > 0) {
    const hiddenY = cursorY + 30 + 3 * 26 + 18;
    ctx.fillStyle = "#D9A441";
    ctx.font = "500 14px 'IBM Plex Mono', 'Noto Sans SC', sans-serif";
    ctx.fillText(t.posterHidden, leftX, hiddenY);
    ctx.fillStyle = "#EFE6D5";
    ctx.font = `400 18px ${sans}`;
    result.shared_gems.forEach((gem, index) => {
      const line = `${String(index + 7).padStart(2, "0")}  ${gem.title} — ${gem.artist}`;
      ctx.fillText(clipToWidth(ctx, line, 860), leftX, hiddenY + 26 + index * 24);
    });
  }

  const hostMark = fitPosterHost(ctx, window.location.host);
  ctx.fillStyle = "#D9A441";
  ctx.font = "600 26px 'Cormorant Garamond', serif";
  ctx.textAlign = "right";
  ctx.fillText("SideB", BRAND_RIGHT, 1008);
  ctx.fillStyle = "#8d8174";
  ctx.font = "400 14px 'IBM Plex Mono', 'Noto Sans SC', sans-serif";
  ctx.fillText(t.posterStamp, BRAND_RIGHT, 1032);
  ctx.font = `400 ${hostMark.size}px 'IBM Plex Mono', 'Noto Sans SC', sans-serif`;
  ctx.fillText(hostMark.text, BRAND_RIGHT, 1052);
  ctx.textAlign = "left";

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not export poster");
  return blob;
}

function fitSplitShareText(score: number, relation: string, hook: string): string {
  const compose = (nextRelation: string, nextHook: string) =>
    `Side A × Side B: ${score}% · ${nextRelation} — "${nextHook}"`;

  const budget = X_COMFORT_LIMIT - 1 - X_URL_WEIGHT;
  let nextRelation = relation;
  let nextHook = hook;
  let text = compose(nextRelation, nextHook);
  if (xWeightedLength(text) <= budget) return text;

  const hookOver = xWeightedLength(text) - budget;
  nextHook = ellipsizeWeighted(hook, Math.max(8, xWeightedLength(hook) - hookOver));
  text = compose(nextRelation, nextHook);
  if (xWeightedLength(text) <= budget) return text;

  const relationOver = xWeightedLength(text) - budget;
  nextRelation = ellipsizeWeighted(relation, Math.max(8, xWeightedLength(relation) - relationOver));
  text = compose(nextRelation, nextHook);
  if (xWeightedLength(text) <= budget && xWeightedLength(text) + 1 + X_URL_WEIGHT <= X_LIMIT) {
    return text;
  }
  return ellipsizeWeighted(text, budget);
}

export function shareSplitOnX(result: SplitResult, lang: Lang, url = window.location.href) {
  const text = fitSplitShareText(
    result.compatibility_score,
    relationTitle(result, lang),
    splitHook(result, lang),
  );
  const params = new URLSearchParams({ text, url });
  openShareIntent(`https://x.com/intent/post?${params.toString()}`);
}
