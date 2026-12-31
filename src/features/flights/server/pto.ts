import "server-only";
import type { Holiday, PtoYear } from "@/features/flights/lib/timeoff";
import { dayMs, isoOf } from "@/lib/dates";
import { getDb, t } from "@/db";
import { HttpError, numberIn, requiredText } from "@/server/http";

// How many pto days I get each year, how many went on things that aren't
// trips, and the days work gives me. The days on trips are counted from the trips themselves.

export const loadPto = (): PtoYear[] => getDb().select().from(t.ptoYears).orderBy(t.ptoYears.year).all();

function holidayList(input: unknown, year: number): Holiday[] | null {
  if (input == null) return null;
  if (!Array.isArray(input) || input.length > 100) throw new HttpError(400, "expected a list of holidays");
  const byDay = new Map<string, Holiday>();
  for (const h of input as (Partial<Holiday> | null)[]) {
    const date = String(h?.date);
    const at = dayMs(date);
    if (Number.isNaN(at) || isoOf(at) !== date || !date.startsWith(`${year}-`)) {
      throw new HttpError(400, `a holiday needs a day in ${year}`);
    }
    byDay.set(date, { date, name: requiredText(h?.name, 60, "the holiday's name") });
  }
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function savePto(input: unknown): PtoYear[] {
  if (!Array.isArray(input) || input.length > 20) throw new HttpError(400, "expected a list of years");
  const rows = input.map((y: Partial<PtoYear> | null) => {
    const year = Math.round(numberIn(y?.year, 2000, 2100, "year"));
    return {
      year,
      allowance: y?.allowance == null ? null : numberIn(y.allowance, 0, 366, "days a year"),
      other: numberIn(y?.other ?? 0, 0, 366, "other days"),
      holidays: holidayList(y?.holidays, year),
    };
  });
  getDb().transaction(tx => {
    for (const { year, ...set } of rows) {
      tx.insert(t.ptoYears).values({ year, ...set }).onConflictDoUpdate({ target: t.ptoYears.year, set }).run();
    }
  });
  return loadPto();
}
