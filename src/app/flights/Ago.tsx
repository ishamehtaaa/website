"use client";
import { useHydrated } from "@/lib/hooks";

// "3 hours ago". The server renders the absolute time; the browser swaps in
// the relative one, which is only right at view time.
export function Ago({ iso, fallback }: { iso: string; fallback: string }) {
  const hydrated = useHydrated();
  const mins = (Date.now() - new Date(iso).getTime()) / 60000;
  let text = fallback;
  if (hydrated && Number.isFinite(mins) && mins >= 0) {
    const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    text =
      mins < 60
        ? rtf.format(-Math.round(mins), "minute")
        : mins < 60 * 36
          ? rtf.format(-Math.round(mins / 60), "hour")
          : rtf.format(-Math.round(mins / 1440), "day");
  }
  return <time dateTime={iso} title={fallback}>{text}</time>;
}
