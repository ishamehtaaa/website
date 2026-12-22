"use client";
import { useHydrated } from "@/lib/hooks";

// SQLite's datetime('now') is UTC without a zone marker: "2026-01-31 18:04:00".
const parseDbDate = (s: string) => new Date(s.replace(" ", "T") + "Z");

// A stored timestamp shown as a date (or, with timeStyle, a date and time) in
// the visitor's own time zone, always written month first ("December 19, 2026").
// The server can't know the zone, so it renders the UTC date and the browser
// swaps in the local one.
export function LocalDate({ value, options }: { value: string; options?: Intl.DateTimeFormatOptions }) {
  const hydrated = useHydrated();
  const d = parseDbDate(value);
  if (Number.isNaN(d.getTime())) return null;
  const text = hydrated
    ? d.toLocaleString("en-US", options)
    : d.toLocaleString("en-US", { ...options, timeZone: "UTC" });
  return <time dateTime={d.toISOString()}>{text}</time>;
}
