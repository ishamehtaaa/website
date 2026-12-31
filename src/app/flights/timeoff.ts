import { DAY, addDays, isoOf, dayMs } from "@/lib/dates";

// What each weekday of a trip costs: a pto day, a wfh day (working from
// there), or nothing ("off": a holiday, or a day I don't work anyway).
// Weekends are never counted.
export type DayUse = "pto" | "wfh" | "off";
type Marks = { pto: string[]; wfh: string[] };

// The nth Monday of a month (0 = January).
function nthMonday(year: number, month: number, n: number): string {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return isoOf(Date.UTC(year, month, 1 + ((8 - first) % 7) + (n - 1) * 7));
}

// Easter Sunday (the usual Gregorian sum).
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return isoOf(Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1));
}

/** A day work gives me off, so it never costs pto. */
export type Holiday = { date: string; name: string };

// B.C.'s statutory holidays, on their real dates: a year's list until I change
// it in settings. One that lands on a weekend isn't moved to the Monday, since
// workplaces differ.
function bcHolidays(year: number): Holiday[] {
  const may24 = Date.UTC(year, 4, 24);
  const days = [
    [`${year}-01-01`, "New Year's Day"],
    [nthMonday(year, 1, 3), "Family Day"],
    [addDays(easter(year), -2), "Good Friday"],
    [isoOf(may24 - ((new Date(may24).getUTCDay() + 6) % 7) * DAY), "Victoria Day"],
    [`${year}-07-01`, "Canada Day"],
    [nthMonday(year, 7, 1), "B.C. Day"],
    [nthMonday(year, 8, 1), "Labour Day"],
    [`${year}-09-30`, "Truth and Reconciliation Day"],
    [nthMonday(year, 9, 2), "Thanksgiving"],
    [`${year}-11-11`, "Remembrance Day"],
    [`${year}-12-25`, "Christmas"],
  ];
  return days.map(([date, name]) => ({ date, name }));
}

/** One year: how much pto I get, what I've used on other things, and the days
 *  work gives me (null until I've changed them from B.C.'s). */
export type PtoYear = { year: number; allowance: number | null; other: number; holidays: Holiday[] | null };

export const yearOf = (iso: string) => Number(iso.slice(0, 4));

export const yearIn = (years: PtoYear[], year: number): PtoYear =>
  years.find(y => y.year === year) ?? { year, allowance: null, other: 0, holidays: null };

export const holidaysIn = (years: PtoYear[], year: number) => yearIn(years, year).holidays ?? bcHolidays(year);

export const holidayOn = (years: PtoYear[], iso: string) =>
  holidaysIn(years, yearOf(iso)).find(h => h.date === iso)?.name ?? null;

export const isWeekend = (iso: string) => [0, 6].includes(new Date(dayMs(iso)).getUTCDay());

const useOf = (m: Marks, iso: string): DayUse => (m.pto.includes(iso) ? "pto" : m.wfh.includes(iso) ? "wfh" : "off");

/** A trip's weekdays, and what each one costs. A weekend day only shows if it
 *  was marked (the old day strip allowed it), so it can be unmarked. */
export function weekdaysOf(trip: Marks & { depart: string; return_on: string }, years: PtoYear[]) {
  const out: { date: string; use: DayUse; holiday: string | null }[] = [];
  for (let d = trip.depart; d <= trip.return_on; d = addDays(d, 1)) {
    const use = useOf(trip, d);
    if (!isWeekend(d) || use !== "off") out.push({ date: d, use, holiday: holidayOn(years, d) });
  }
  return out;
}

/** The marks for new dates: days already on the trip keep theirs, days new to
 *  it start as pto unless they're a weekend or a holiday. */
export function marksFor(years: PtoYear[], depart: string, return_on: string, old?: Marks & { depart: string; return_on: string }): Marks {
  const pto: string[] = [];
  const wfh: string[] = [];
  for (let d = depart; d <= return_on; d = addDays(d, 1)) {
    const kept = old && d >= old.depart && d <= old.return_on;
    const use = kept ? useOf(old, d) : isWeekend(d) || holidayOn(years, d) ? "off" : "pto";
    if (use === "pto") pto.push(d);
    else if (use === "wfh") wfh.push(d);
  }
  return { pto, wfh };
}

/** Trips after my holidays change: a day that became one stops costing pto, and
 *  a day that no longer is one costs pto again. */
export function withHolidays<T extends Marks & { depart: string; return_on: string }>(trips: T[], before: PtoYear[], after: PtoYear[]): T[] {
  return trips.map(trip => {
    let pto = trip.pto;
    for (let d = trip.depart; d <= trip.return_on; d = addDays(d, 1)) {
      const was = holidayOn(before, d) !== null;
      const is = holidayOn(after, d) !== null;
      if (was === is) continue;
      if (is) pto = pto.filter(x => x !== d);
      else if (!isWeekend(d) && useOf(trip, d) === "off") pto = [...pto, d].sort();
    }
    return pto === trip.pto ? trip : { ...trip, pto };
  });
}

export const ptoLeft = (n: number) => (n < 0 ? `${-n} over` : `${n} left`);

/** pto days on these trips that fall in a year (a trip over New Year is split). */
export const ptoIn = (trips: { pto: string[] }[], year: number) =>
  trips.reduce((n, t) => n + t.pto.filter(d => d.startsWith(`${year}-`)).length, 0);
