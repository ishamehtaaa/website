import { dayText } from "@/lib/dates";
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
export const md = dayText; // Mar 14, 2026
export const wd = (iso: string) => fmt(iso, { weekday: "short" }); // Sat
export const wmd = (iso: string) => fmt(iso, { weekday: "short", month: "short", day: "numeric", year: "numeric" }); // Sat, Mar 14, 2026

// Nov 10 to 15, 2026, Jun 30 to Jul 5, 2026, Dec 28, 2026 to Jan 3, 2027
export function mdRange(a: string, b: string): string {
  if (a.slice(0, 4) !== b.slice(0, 4)) return `${md(a)} to ${md(b)}`;
  const start = fmt(a, { month: "short", day: "numeric" });
  return `${start} to ${a.slice(0, 7) === b.slice(0, 7) ? fmt(b, { day: "numeric" }) + `, ${b.slice(0, 4)}` : md(b)}`;
}

// "5 days early": how far a price's dates are from the trip's own
export const offBy = (shift: number) => `${Math.abs(shift)} ${Math.abs(shift) === 1 ? "day" : "days"} ${shift < 0 ? "early" : "later"}`;

// How a price compares with what Google says it usually costs. Within 5% is
// just the usual price; empty when Google doesn't say.
export function versusUsual(p: { price_num: number; usual?: string | null; is_deal: boolean }): string {
  const usual = Number(p.usual?.replace(/[^\d.]/g, ""));
  if (!usual) return p.is_deal ? "a deal" : "";
  const pct = Math.round((1 - p.price_num / usual) * 100);
  return Math.abs(pct) < 5 ? "about the usual price" : `${Math.abs(pct)}% ${pct > 0 ? "under" : "over"} usual`;
}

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
