import "server-only";

// A short fingerprint of each of a home's photos, so the same home posted
// twice can be told by its pictures (`groupSame` in features/homes/lib/match.ts). It's
// which of each pair of neighbouring spots is brighter, on a 9 by 8 copy, so
// size and quality don't matter.

const PHOTOS = 8; // of each home

const small = (url: string) =>
  url.replace("_1200x900", "_600x450").replace("/1280x960", "/medium").replace("kijijica-1600-webp", "kijijica-200-jpg");

async function print(url: string): Promise<string | null> {
  try {
    const res = await fetch(small(url), { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const { default: sharp } = await import("sharp");
    const spots = await sharp(Buffer.from(await res.arrayBuffer())).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
    let bits = "";
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += spots[y * 9 + x] > spots[y * 9 + x + 1] ? "1" : "0";
    return BigInt(`0b${bits}`).toString(16).padStart(16, "0");
  } catch {
    return null;
  }
}

// null when none of them could be read, to try again another time
export async function photoPrints(photos: string[]): Promise<string[] | null> {
  const prints = (await Promise.all(photos.slice(0, PHOTOS).map(print))).filter(p => p !== null);
  return prints.length ? prints : null;
}
