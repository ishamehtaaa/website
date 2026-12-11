// The output's shape, shared by the page (to show what you'll get) and the
// converter. Kept apart from convert.ts so the page can use these without
// loading the video library.

export const FPS = 30;
export const MAX_SOUND_SPEED = 8; // past this, sped-up sound is just noise
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 10_000;
export const INSTAGRAM_MIN_SECONDS = 3;
const LONG_SIDE = 1920;
const SHORT_SIDE = 1080;

// Output size: the source's shape, shrunk to fit 1920 × 1080 (either way up),
// rounded to even numbers as H.264 requires.
export function outputSize(width: number, height: number) {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const scale = Math.min(1, LONG_SIDE / long, SHORT_SIDE / short);
  const even = (n: number) => Math.max(2, 2 * Math.round((n * scale) / 2));
  return { width: even(width), height: even(height) };
}

// Output frames: one every 1/30 s of the sped-up video, at least one.
export const frameCount = (duration: number, speed: number) => Math.max(1, Math.floor((duration / speed) * FPS + 1e-6));
