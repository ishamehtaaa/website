import "server-only";
import type { PtoYear } from "@/app/flights/timeoff";
import { getDb, t } from "@/db";
import { HttpError, numberIn } from "./http";

// How many pto days I get each year and how many went on things that aren't
// trips. The days on trips are counted from the trips themselves.

export const loadPto = (): PtoYear[] => getDb().select().from(t.ptoYears).orderBy(t.ptoYears.year).all();

export function savePto(input: unknown): PtoYear[] {
  if (!Array.isArray(input) || input.length > 20) throw new HttpError(400, "expected a list of years");
  const rows = input.map((y: Partial<PtoYear> | null) => ({
    year: Math.round(numberIn(y?.year, 2000, 2100, "year")),
    allowance: y?.allowance == null ? null : numberIn(y.allowance, 0, 366, "days a year"),
    other: numberIn(y?.other ?? 0, 0, 366, "other days"),
  }));
  getDb().transaction(tx => {
    for (const { year, ...set } of rows) {
      tx.insert(t.ptoYears).values({ year, ...set }).onConflictDoUpdate({ target: t.ptoYears.year, set }).run();
    }
  });
  return loadPto();
}
