"use client";
import { useState } from "react";
import { Field } from "@/components/modal";
import type { TravelWindow } from "@/features/flights/server/flights";
import { DateInput } from "@/components/date-input";
import { addDays, daysBetween } from "@/lib/dates";
import { mdRange, wmd } from "@/features/flights/lib/days";
import { holidaysIn, isWeekend, ptoIn, ptoLeft, withHolidays, yearIn, yearOf, type Holiday, type PtoYear } from "@/features/flights/lib/timeoff";
import { Num, SectionSave, useSection } from "./section";

const LONGEST = 60; // days off added at once

// Days in a row with the same name are one entry (a weekend doesn't split them).
function runsOf(holidays: Holiday[]): Holiday[][] {
  const runs: Holiday[][] = [];
  for (const h of holidays) {
    const prev = runs.at(-1)?.at(-1);
    if (prev && prev.name === h.name && daysBetween(prev.date, h.date) <= 3) runs[runs.length - 1].push(h);
    else runs.push([h]);
  }
  return runs;
}

// This year and next, and any later year with something in it: the pto I get,
// where it goes, and the days work gives me.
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
  const section = useSection(years, onSave);
  const { draft } = section;
  const thisYear = yearOf(today);
  const shown = [...new Set([thisYear, thisYear + 1, ...trips.flatMap(t => t.pto.map(yearOf)), ...draft.map(y => y.year)])]
    .filter(y => y >= thisYear)
    .sort((a, b) => a - b);
  // what the trips cost once these holidays are saved
  const costed = withHolidays(trips, years, draft);

  const set = (rows: PtoYear[]) =>
    section.setDraft([...draft.filter(y => !rows.some(r => r.year === y.year)), ...rows].sort((a, b) => a.year - b.year));

  function add(days: Holiday[]) {
    const dates = new Set(days.map(d => d.date));
    set(
      [...new Set(days.map(d => yearOf(d.date)))].map(year => ({
        ...yearIn(draft, year),
        holidays: [...holidaysIn(draft, year).filter(h => !dates.has(h.date)), ...days.filter(d => yearOf(d.date) === year)].sort((a, b) =>
          a.date.localeCompare(b.date),
        ),
      })),
    );
  }

  return (
    <section>
      {shown.map(year => {
        const row = yearIn(draft, year);
        const holidays = holidaysIn(draft, year);
        const ahead = runsOf(holidays.filter(h => h.date >= today));
        const used = ptoIn(costed, year);
        const left = row.allowance === null ? null : row.allowance - row.other - used;
        return (
          <div key={year} className="ptoyear">
            <h2 className="shead">
              {year}
              {left !== null && <span className={left < 0 ? "pleft over" : "pleft"}>{ptoLeft(left)}</span>}
            </h2>
            <div className="rline">
              <span>
                <Num value={row.allowance} step={0.5} label={`pto days in ${year}`} onChange={allowance => set([{ ...row, allowance }])} />
                pto days
              </span>
              <span>
                <Num value={row.other} step={0.5} label={`pto used on other things in ${year}`} onChange={v => set([{ ...row, other: v ?? 0 }])} />
                used on other things
              </span>
              <span>{used} on trips</span>
            </div>
            <p className="rlabel">company holidays</p>
            <div className="chips">
              {ahead.map(run => {
                const [first, last] = [run[0], run[run.length - 1]];
                const when = first === last ? wmd(first.date) : mdRange(first.date, last.date);
                return (
                  <span key={first.date} className="chip place">
                    {when}: {first.name}
                    <button
                      type="button"
                      aria-label={`remove ${first.name}, ${when}`}
                      onClick={() => set([{ ...row, holidays: holidays.filter(h => !run.includes(h)) }])}
                    >
                      ×
                    </button>
                  </span>
                );
              })}
              {!ahead.length && <span className="hint">none left</span>}
            </div>
          </div>
        );
      })}
      <AddDaysOff today={today} onAdd={add} />
      <SectionSave section={section} label="save pto" />
    </section>
  );
}

// One day, or a stretch like a winter shutdown (its weekends are skipped).
function AddDaysOff({ today, onAdd }: { today: string; onAdd: (days: Holiday[]) => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [name, setName] = useState("");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const days = Array.from({ length: daysBetween(from, to || from) + 1 }, (_, i) => addDays(from, i));
    onAdd(days.filter(d => days.length === 1 || !isWeekend(d)).map(date => ({ date, name: name.trim() || "day off" })));
    setFrom("");
    setTo("");
    setName("");
  }

  return (
    <form className="addoff" onSubmit={submit}>
      <Field label="company holiday">
        <DateInput required min={`${yearOf(today)}-01-01`} max="2100-12-31" value={from} onChange={e => setFrom(e.target.value)} />
      </Field>
      <Field label="last day, if longer">
        <DateInput min={from || undefined} max={from ? addDays(from, LONGEST - 1) : undefined} value={to} onChange={e => setTo(e.target.value)} />
      </Field>
      <Field label="name">
        <input value={name} maxLength={60} placeholder="winter shutdown" onChange={e => setName(e.target.value)} />
      </Field>
      <button type="submit" className="btn">
        add
      </button>
    </form>
  );
}
