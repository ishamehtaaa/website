// A calendar day ("2026-12-03") as it's written everywhere on the site:
// "Dec 3, 2026". Kept in UTC so it's the same day in every time zone. Anything
// that isn't a day shows as it is.
const DAY_TEXT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function dayText(iso: string): string {
  const t = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(t) ? iso : DAY_TEXT.format(t);
}
