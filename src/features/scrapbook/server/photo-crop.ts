import "server-only";
import type { PhotoCrop } from "@/lib/types";
import { HttpError } from "@/server/http";
import { imageBytes } from "@/server/images";

// Fractions in the editor's coordinate system, after clockwise quarter turns.
export function readCrop(value: unknown): PhotoCrop | null {
  if (value === null) return null;
  const invalid = new HttpError(400, "invalid photo crop");
  if (!value || typeof value !== "object") throw invalid;
  const { left, top, right, bottom, turns } = value as PhotoCrop;
  if (![left, top, right, bottom, turns].every(Number.isFinite) ||
      !Number.isInteger(turns) || turns < 0 || turns > 3 ||
      left < 0 || top < 0 || right > 1 || bottom > 1 ||
      right - left < 0.09999 || bottom - top < 0.09999) throw invalid;
  if (!turns && !left && !top && right === 1 && bottom === 1) return null;
  return { left, top, right, bottom, turns };
}

export const cropKey = (crop: PhotoCrop | null) =>
  crop ? [crop.turns, crop.left, crop.top, crop.right, crop.bottom].join(",") : "";

export async function renderCrop(original: string, crop: PhotoCrop) {
  const source = imageBytes(original);
  if (!source) throw new HttpError(400, "couldn't read this photo");
  const { default: sharp } = await import("sharp");
  const image = sharp(source.bytes);
  const { autoOrient } = await image.metadata();
  const width = crop.turns % 2 ? autoOrient.height : autoOrient.width;
  const height = crop.turns % 2 ? autoOrient.width : autoOrient.height;
  const left = Math.min(width - 1, Math.round(crop.left * width));
  const top = Math.min(height - 1, Math.round(crop.top * height));
  const bytes = await image.autoOrient().rotate(crop.turns * 90).extract({
    left, top,
    width: Math.max(1, Math.round(crop.right * width) - left),
    height: Math.max(1, Math.round(crop.bottom * height) - top),
  }).webp({ quality: 90 }).toBuffer();
  return `data:image/webp;base64,${bytes.toString("base64")}`;
}
