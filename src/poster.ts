import type { PressResult, SongInput } from "../shared/press";

const SIZE = 1080;

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
): number {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
    }
    if (lines.length === maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);

  lines.forEach((line, index) => {
    const clipped =
      index === maxLines - 1 && lines.length === maxLines && words.join(" ") !== lines.join(" ")
        ? `${line.replace(/[.,;:]?$/, "")}…`
        : line;
    ctx.fillText(clipped, x, y + index * lineHeight);
  });

  return y + lines.length * lineHeight;
}

function drawVinyl(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, accent: string) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#141210";
  ctx.fill();

  for (let r = radius - 8; r > 78; r -= 7) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = r % 14 === 0 ? "rgba(239,230,213,0.08)" : "rgba(255,255,255,0.035)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 72, 0, Math.PI * 2);
  ctx.fillStyle = "#EFE6D5";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 72, -Math.PI / 2, Math.PI / 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fillStyle = "#12100E";
  ctx.fill();
  ctx.restore();
}

export async function renderPoster(options: {
  result: PressResult;
  songs: SongInput[];
  lang: "en" | "zh";
}): Promise<Blob> {
  await document.fonts.ready;

  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");

  const { result, songs, lang } = options;
  const review = lang === "zh" ? result.review_zh : result.review_en;
  const persona = lang === "zh" ? result.persona_title_zh : result.persona_title;

  ctx.fillStyle = "#12100E";
  ctx.fillRect(0, 0, SIZE, SIZE);

  ctx.fillStyle = "#1B1714";
  ctx.fillRect(0, 0, SIZE, SIZE);

  ctx.fillStyle = "rgba(239,230,213,0.03)";
  for (let i = 0; i < 1800; i += 1) {
    ctx.fillRect(Math.random() * SIZE, Math.random() * SIZE, 1.2, 1.2);
  }

  ctx.fillStyle = "#EFE6D5";
  ctx.fillRect(72, 72, 560, 560);
  ctx.fillStyle = result.accent_color;
  ctx.fillRect(430, 72, 202, 560);

  ctx.fillStyle = "#1B1714";
  ctx.font = "700 72px 'Cormorant Garamond', serif";
  ctx.fillText("SIDE B", 112, 330);
  ctx.font = "500 22px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "#5b5148";
  ctx.fillText(`PRESSING #${result.pressing_no}`, 114, 372);
  ctx.fillRect(114, 392, 120, 2);

  drawVinyl(ctx, 760, 250, 210, result.accent_color);

  ctx.fillStyle = "#EFE6D5";
  ctx.font = "600 42px 'Cormorant Garamond', serif";
  ctx.fillText(persona, 72, 700);

  ctx.fillStyle = result.accent_color;
  ctx.font = "500 20px 'IBM Plex Mono', monospace";
  ctx.fillText(result.album_title.toUpperCase(), 72, 736);

  ctx.fillStyle = "#d8cbb8";
  ctx.font = "400 24px Outfit, sans-serif";
  wrapText(ctx, review, 72, 786, 936, 34, 4);

  ctx.fillStyle = "#8d8174";
  ctx.font = "500 16px 'IBM Plex Mono', monospace";
  ctx.fillText(lang === "zh" ? "你的三首歌" : "YOUR THREE SONGS", 72, 940);

  ctx.fillStyle = "#EFE6D5";
  ctx.font = "400 20px Outfit, sans-serif";
  songs.forEach((song, index) => {
    ctx.fillText(`${index + 1}. ${song.title} — ${song.artist}`, 72, 972 + index * 28);
  });

  ctx.fillStyle = "#D9A441";
  ctx.font = "600 22px 'Cormorant Garamond', serif";
  ctx.fillText("SideB", 930, 1032);
  ctx.fillStyle = "#8d8174";
  ctx.font = "400 14px 'IBM Plex Mono', monospace";
  ctx.fillText("TOKYO", 936, 1052);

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

export function shareOnX(result: PressResult) {
  const text = `Just pressed my Side B: ${result.persona_title} — "${result.album_title}" (Pressing #${result.pressing_no}). The hidden side of my playlist. #SideB`;
  const url = `https://x.com/intent/post?text=${encodeURIComponent(text)}`;
  window.open(url, "_blank", "noopener,noreferrer");
}
