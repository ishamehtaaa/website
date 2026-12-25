import type { SunAt } from "@/components/Sun";
import type { Level } from "@/server/flights";

// Shared by the flights page and its settings. Everything is a calendar day
// ("2026-03-14"), kept in UTC so nothing shifts with the viewer's time zone.
export const DAY = 86_400_000;
export const ms = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => isoOf(ms(iso) + n * DAY);
export const daysBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY);
// anything that isn't a day (a plan Claude dated "Mar 5") shows as it is
export const fmt = (iso: string, o: Intl.DateTimeFormatOptions) =>
  Number.isNaN(ms(iso)) ? iso : new Intl.DateTimeFormat("en", { timeZone: "UTC", ...o }).format(ms(iso));
export const md = (iso: string) => fmt(iso, { month: "short", day: "numeric" }); // Mar 14
export const wd = (iso: string) => fmt(iso, { weekday: "short" }); // Sat
export const wmd = (iso: string) => fmt(iso, { weekday: "short", month: "short", day: "numeric" }); // Sat, Mar 14

export const LEVEL_LABEL: Record<Level, string> = {
  book: "book",
  soon: "decide soon",
  watch: "watch",
  closed: "not on sale",
  none: "no prices",
};

// each verdict as a time of day: not on sale yet is before dawn, watching is
// sunrise, book now is noon, decide soon is sunset (time's nearly up), and no
// prices is a cloud
export const LEVEL_AT: Record<Level, SunAt> = {
  book: "noon",
  soon: "set",
  watch: "rise",
  closed: "night",
  none: "cloud",
};
