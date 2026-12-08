"use client";
import { parseDbDate } from "@/lib/dates";
import { useHydrated } from "@/lib/hooks";

// A stored timestamp shown as a date in the visitor's own time zone and locale.
// The server can't know those, so it renders the UTC date and the browser
// swaps in the local one.
export function LocalDate({ value, options }: { value: string; options?: Intl.DateTimeFormatOptions }) {
  const hydrated = useHydrated();
  const d = parseDbDate(value);
  if (Number.isNaN(d.getTime())) return null;
  const text = hydrated
    ? d.toLocaleDateString(undefined, options)
    : d.toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
  return <time dateTime={d.toISOString()}>{text}</time>;
}
