const COVER_SIZE = 768;
const THUMB_SIZE = 240;
const COVER_QUALITY = 0.82;
const THUMB_QUALITY = 0.72;

export interface ProcessedCover {
  displayUrl: string;
  thumbUrl: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read that photo"));
    image.src = src;
  });
}

function drawSquare(
  image: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  size: number,
  quality: number,
): string {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");

  const side = Math.min(sourceWidth, sourceHeight);
  const sx = (sourceWidth - side) / 2;
  const sy = (sourceHeight - side) / 2;
  ctx.fillStyle = "#EFE6D5";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(image, sx, sy, side, side, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", quality);
}

export async function processCoverFile(file: File): Promise<ProcessedCover> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please choose an image file");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    return {
      displayUrl: drawSquare(image, image.naturalWidth, image.naturalHeight, COVER_SIZE, COVER_QUALITY),
      thumbUrl: drawSquare(image, image.naturalWidth, image.naturalHeight, THUMB_SIZE, THUMB_QUALITY),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function processCoverDataUrl(dataUrl: string): Promise<ProcessedCover> {
  const image = await loadImage(dataUrl);
  return {
    displayUrl: drawSquare(image, image.naturalWidth, image.naturalHeight, COVER_SIZE, COVER_QUALITY),
    thumbUrl: drawSquare(image, image.naturalWidth, image.naturalHeight, THUMB_SIZE, THUMB_QUALITY),
  };
}

export async function loadPosterImage(src: string): Promise<HTMLImageElement | ImageBitmap> {
  if (typeof createImageBitmap === "function") {
    try {
      const response = await fetch(src);
      const blob = await response.blob();
      return await createImageBitmap(blob);
    } catch {
      // Fall through to HTMLImageElement for older browsers.
    }
  }
  return loadImage(src);
}
