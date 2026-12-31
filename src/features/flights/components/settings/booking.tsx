"use client";
import type { FlightSettings, Haul, StaySettings } from "@/features/flights/server/flights";
import { HaulIcon } from "@/components/haul-icon";
import { HAULS, type HaulOf } from "@/features/flights/lib/hauls";
import { type Commit, Num, SectionSave, useSection } from "./section";

// When to book: per haul, how far ahead (what counts as a deal is Google's
// call, so there's nothing to set).
export function Rules({
  settings: s,
  haulOf,
  currency,
  commit,
}: {
  settings: FlightSettings;
  haulOf: HaulOf;
  currency: string;
  commit: Commit;
}) {
  // only the numbers: trips and places save on their own
  const section = useSection(s.dashboard, r => commit({ dashboard: r }, "saved"));
  const { draft: r, setDraft: setR } = section;

  // a few of your places per haul, so the rows read as "Mexico City, Cancún…" not "medium"
  const examples = (h: Haul) => {
    const mine = s.destinations.curated.filter(p => haulOf(p) === h).map(p => p.name);
    return mine.length ? mine.slice(0, 3).join(", ") + (mine.length > 3 ? ` +${mine.length - 3}` : "") : "none of your places";
  };
  const setD = (d: Partial<FlightSettings["dashboard"]>) => setR({ ...r, ...d });

  return (
    <section className="rules">
      <h2 className="shead">when to book</h2>

      <div className="rtable">
        {HAULS.map(h => {
          const range = r.sweet_spot[h] ?? { min: 0, max: 0 };
          const setRange = (k: "min" | "max", v: number | null) =>
            setD({ sweet_spot: { ...r.sweet_spot, [h]: { ...range, [k]: v ?? 0 } } });
          return (
            <div key={h} className="rrow">
              <span className="rl">
                <b>
                  <HaulIcon haul={h} />
                  {h} flights
                </b>
                <i>{examples(h)}</i>
              </span>
              <span className="rline">
                book
                <Num value={range.max} label={`${h} book from`} onChange={v => setRange("max", v)} />
                to
                <Num value={range.min} label={`${h} book until`} onChange={v => setRange("min", v)} />
                days before
              </span>
            </div>
          );
        })}
      </div>

      <details className="fold">
        <summary>fine-tuning</summary>
        <div className="rtable">
          <span className="rline">
            warn when the last scan is over
            <Num value={r.stale_after_hours} label="hours" onChange={v => setD({ stale_after_hours: v ?? 12 })} />
            hours old
          </span>
          <span className="rline">
            ignore price moves under
            <Num value={r.min_change} label="smallest move" onChange={v => setD({ min_change: v ?? 0 })} />
            {currency}
          </span>
        </div>
      </details>

      <SectionSave section={section} label="save" />
    </section>
  );
}

// Hotels and rentals, rationed to SerpApi's monthly searches.
export function Stays({
  stays,
  used,
  hasKey,
  commit,
}: {
  stays: StaySettings;
  used: number;
  hasKey: boolean;
  commit: Commit;
}) {
  const section = useSection(stays, r => commit({ stays: r }, "saved"));
  const r = section.draft;
  const set = (x: Partial<StaySettings>) => section.setDraft({ ...r, ...x });

  return (
    <section className="rules">
      <h2 className="shead">
        stays <span>{hasKey ? `${used} of ${stays.monthly_searches} searches this month` : "needs SERPAPI_KEY in the scanner's .env"}</span>
      </h2>

      <div className="rtable">
        <label className="check">
          <input type="checkbox" checked={r.enabled} onChange={e => set({ enabled: e.target.checked })} />
          look up hotels and rentals
        </label>
        <span className="rline">
          for
          <Num value={r.guests} label="guests" onChange={v => set({ guests: Math.min(Math.max(v ?? 2, 1), 6) })} />
          {r.guests === 1 ? "guest" : "guests"}
        </span>
      </div>

      <details className="fold">
        <summary>fine-tuning</summary>
        <div className="rtable">
          <span className="rline">
            check again every
            <Num value={r.refresh_days} label="days between checks" onChange={v => set({ refresh_days: Math.max(v ?? 3, 1) })} />
            days
          </span>
          <span className="rline">
            use at most
            <Num value={r.monthly_searches} step={10} label="searches a month" onChange={v => set({ monthly_searches: v ?? 0 })} />
            searches a month (250 are free)
          </span>
        </div>
      </details>

      <SectionSave section={section} label="save stays" />
    </section>
  );
}

