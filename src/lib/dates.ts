// Calendar arithmetic uses UTC so daylight saving never adds or loses a day.
export const DAY = 86_400_000;
export const dayMs = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => isoOf(dayMs(iso) + n * DAY);
export const daysBetween = (a: string, b: string) => Math.round((dayMs(b) - dayMs(a)) / DAY);

// A calendar day ("2026-12-03") as it's written everywhere on the site:
// "Dec 3, 2026". Kept in UTC so it's the same day in every time zone. Anything
// that isn't a day shows as it is.
const DAY_TEXT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function dayText(iso: string): string {
  const t = dayMs(iso);
  return Number.isNaN(t) ? iso : DAY_TEXT.format(t);
}
