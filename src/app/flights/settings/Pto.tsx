"use client";
import type { TravelWindow } from "@/server/flights";
import { ptoIn, type PtoYear } from "../timeoff";
import { Num, SectionSave, useSection } from "./section";

export const ptoLeft = (n: number) => (n < 0 ? `${-n} over` : `${n} left`);

// A line per year: what trips take, and what's left.
export function Pto({
  trips,
  years,
  today,
  onSave,
}: {
  trips: TravelWindow[];
  years: PtoYear[];
  today: string;
  onSave: (years: PtoYear[]) => Promise<void>;
}) {
  const thisYear = Number(today.slice(0, 4));
  // from this year on: every year with a pto day on a trip, or one I've
  // filled in (just this year when there's neither)
  const known = [...trips.flatMap(t => t.pto.map(d => Number(d.slice(0, 4)))), ...years.map(y => y.year)].filter(y => y >= thisYear);
  const shown = known.length ? [...new Set(known)].sort((a, b) => a - b) : [thisYear];
  const rowFor = (list: PtoYear[], year: number) => list.find(y => y.year === year) ?? { year, allowance: null, other: 0 };
  const section = useSection(years, draft => onSave(shown.map(y => rowFor(draft, y))));
  const set = (row: PtoYear) => section.setDraft([...section.draft.filter(y => y.year !== row.year), row].sort((a, b) => a.year - b.year));

  return (
    <section className="ptoyears">
      {shown.map(year => {
        const row = rowFor(section.draft, year);
        const used = ptoIn(trips, year);
        const left = row.allowance === null ? null : row.allowance - row.other - used;
        return (
          <div key={year} className="ptoyear">
            <b className="py">{year}</b>
            <span className="rline">
              <Num value={row.allowance} step={0.5} label={`pto days in ${year}`} onChange={allowance => set({ ...row, allowance })} />
              days a year
            </span>
            <span className="rline">{used} on trips</span>
            <span className="rline">
              <Num value={row.other} step={0.5} label={`pto used on other things in ${year}`} onChange={v => set({ ...row, other: v ?? 0 })} />
              on other things
            </span>
            <span className={left !== null && left < 0 ? "pleft over" : "pleft"}>{left === null ? "" : ptoLeft(left)}</span>
          </div>
        );
      })}
      <SectionSave section={section} label="save pto" />
    </section>
  );
}

