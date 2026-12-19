import "server-only";
import { HttpError } from "./http";

// Scrapbook photos and thoughts' pictures are stored as data URLs and served
// from their own URLs.

// Only plain raster images: an SVG or HTML "picture" served from this origin
// could run script with my session.
const IMAGE_DATA_URL = /^data:image\/(png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_CHARS = 6_000_000;

// A picture from a request body (whitespace dropped), or a 400 saying `refusal`.
export function imageDataUrl(value: unknown, refusal: string): string {
  const image = String(value || "").replace(/\s+/g, "");
  if (image.length > MAX_IMAGE_CHARS || !IMAGE_DATA_URL.test(image)) throw new HttpError(400, refusal);
  return image;
}

// The bytes and type of a stored picture, or null if it isn't a valid one.
export function imageBytes(dataUrl: string | null): { mime: string; bytes: Buffer } | null {
  const m = dataUrl && /^data:(image\/(?:png|jpeg|gif|webp|avif));base64,([\s\S]*)$/.exec(dataUrl);
  return m ? { mime: m[1], bytes: Buffer.from(m[2], "base64") } : null;
}

// A picture whose URL never serves anything else, so it caches forever
// (privately unless anyone may see it).
export function imageResponse(req: Request, image: { mime: string; bytes: Buffer }, isPublic: boolean, etag: string) {
  const headers = {
    "Content-Type": image.mime,
    "Cache-Control": `${isPublic ? "public" : "private"}, max-age=31536000, immutable`,
    ETag: etag,
  };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(image.bytes), { headers });
}
