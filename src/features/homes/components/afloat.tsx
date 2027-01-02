"use client";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Chip } from "@/components/chips";
import { DateInput } from "@/components/date-input";
import { freeName, freeShort } from "@/features/homes/lib/say";
import { placeAt, placeName } from "@/features/homes/lib/search";
import { FEATURES, type Feature } from "@/features/homes/lib/types";
import { WITHIN } from "@/features/homes/lib/trips";
import { byFree, SORTS, type Kept, type Search, type Sort, type View } from "@/features/homes/lib/view";
import { dayText } from "@/lib/dates";
import { flip } from "@/lib/lists";
import { useLatest, usePopover } from "@/lib/hooks";
import { cx, plural } from "@/lib/text";
import { Icon } from "./facts";
import { Slide } from "./slide";

type Asked = Required<Search>;
const BEDS = [1, 2, 3, 4, 5];
const BATHS = [1, 1.5, 2, 2.5, 3, 4];
const FAR = [1, 2, 3, 5, 8, 10, 15, 25];
const upTo = (steps: number[], ...own: number[]) => [...new Set([...steps, ...own])].sort((a, b) => a - b);

const SORTED: Record<Sort, string> = { "best first": "best first", "move-in": "soonest first", newest: "newest first", cheapest: "cheapest first", closest: "closest first", "shortest trips": "shortest trips", biggest: "biggest first" };

// When it has to be free, and what to call that.
function whenOf(s: Asked, v: View): [string, string] {
  const [first, ...more] = v.free.map(freeShort);
  if (first) return [more.length ? `${first} +${more.length}` : first, "free"];
  return s.moveIn ? [dayText(s.moveIn).replace(/, \d{4}$/, ""), "free by"] : ["any day", "move-in"];
}

// What's being looked for, afloat on the same sea as the shore beside it
// (shore.tsx), with what it's set to underneath. Pressing one opens its
// controls: under it, or from the bottom of a phone. They apply right away.
export function Afloat({
  asked: s,
  kept: { search: usual, filters },
  view,
  places,
  owner,
  trips,
  areas,
  has,
  frees,
  counts,
  onAsk,
  onChange,
}: {
  asked: Asked;
  kept: Kept; // the search this started from
  view: View;
  places: string[];
  owner: boolean;
  trips: boolean; // there's somewhere to get to
  areas: string[];
  has: Feature[]; // the extras worth offering
  frees: string[]; // and the move-in months
  counts: Map<string, number>; // how many homes each has
  onAsk: (part: Search) => void;
  onChange: (part: Partial<View>) => void;
}) {
  const far = upTo(FAR, s.radiusKm, usual.radiusKm);
  const changed = (...keys: (keyof Search)[]) => keys.some(k => s[k] !== usual[k]);
  const extras = [...view.has, ...(view.fresh ? (["fresh"] as const) : [])];
  const nameOf = (e: (typeof extras)[number]) => (e === "fresh" ? "posted today" : e);
  const [when, whenNote] = whenOf(s, view);
  return (
    <div className="hm-afloat" role="group" aria-label="search">
      <Thing label="beds" art={<Bed />} says={`${s.minBeds}+`} note="beds" on={changed("minBeds")}>
        <Perch label="bedrooms" who="gull" value={s.minBeds} options={upTo(BEDS, s.minBeds)} onPick={minBeds => onAsk({ minBeds })} />
      </Thing>
      <Thing label="baths" art={<Tub />} says={`${s.minBaths}+`} note="baths" on={changed("minBaths")}>
        <Perch label="bathrooms" who="whale" value={s.minBaths} options={upTo(BATHS, s.minBaths)} onPick={minBaths => onAsk({ minBaths })} />
      </Thing>
      <Thing label="where" art={<i className="hm-turtle" />} says={view.area ? "only" : view.within ? `${view.within} min` : `${s.radiusKm} km`} note={view.area ?? (view.within ? "trips at most" : placeName(s.place))} on={view.area !== filters.area || view.within !== filters.within || changed("radiusKm", "place")}>
        <Slide label="distance" names={["how far"]} show={([i]) => `within ${far[i]} km`} value={[far.indexOf(s.radiusKm)]} max={far.length - 1} step={1} onPick={([i]) => onAsk({ radiusKm: far[i] })}>
          <span className="hm-turtle" />
        </Slide>
        <label className="hm-row side">
          <span>from</span>
          <select className="input" value={s.place} onChange={e => onAsk({ place: e.target.value })}>
            {[...new Set([usual.place, s.place, ...places])].map(p => (
              <option key={p} value={p}>
                {placeName(p)}
              </option>
            ))}
          </select>
        </label>
        {owner && <Pin onPick={place => onAsk({ place })} />}
        <label className="hm-row side">
          <span>only in</span>
          <select className="input" value={view.area ?? ""} onChange={e => onChange({ area: e.target.value || null })}>
            <option value="">any area</option>
            {areas.map(a => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        {(trips || view.within !== null) && (
          <div className="hm-row" role="group" aria-label="trips at most">
            <p>trips at most</p>
            <div className="chips">
              <Chip on={view.within === null} onClick={() => onChange({ within: null })}>
                any
              </Chip>
              {WITHIN.map(m => (
                <Chip key={m} on={view.within === m} onClick={() => onChange({ within: m })}>
                  {m} min
                </Chip>
              ))}
            </div>
          </div>
        )}
      </Thing>
      <Thing label="move-in" art={<Buoy />} says={when} note={whenNote} on={String(view.free) !== String(filters.free) || changed("moveIn")}>
        <label className="hm-row side">
          <span>free by</span>
          <FreeBy key={s.moveIn} value={s.moveIn} onPick={moveIn => onAsk({ moveIn })} />
        </label>
        {frees.length > 0 && (
          <div className="hm-row" role="group" aria-label="only homes free">
            <p>only homes free</p>
            <div className="hm-when">
              {frees.map(f => (
                <button key={f} type="button" className={cx("hm-page", f === "unsaid" && "unsaid")} aria-pressed={view.free.includes(f)} aria-label={`${freeName(f)}, ${plural(counts.get(f) ?? 0, "home")}`} onClick={() => onChange({ free: flip(view.free, f).sort(byFree) })}>
                  <b>{freeShort(f)}</b>
                  <span className="hint">{counts.get(f) ?? 0}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </Thing>
      <Thing
        label="extras"
        art={<Crate />}
        says={extras.length ? extras.slice(0, 3).map(e => <Icon key={e} of={e} />) : "any"}
        said={extras.map(nameOf).join(", ") || "any"}
        note={extras.length === 1 ? nameOf(extras[0]) : extras.length ? `${extras.length} extras` : "extras"}
        on={view.fresh !== filters.fresh || String(view.has) !== String(filters.has)}
      >
        <div className="hm-row chips">
          {has.map(f => (
            <Chip key={f} on={view.has.includes(f)} onClick={() => onChange({ has: FEATURES.filter(x => flip(view.has, f).includes(x)) })}>
              <Icon of={f} />
              {f}
            </Chip>
          ))}
          <Chip on={view.fresh} onClick={() => onChange({ fresh: !view.fresh })}>
            <Icon of="fresh" />
            posted today
          </Chip>
        </div>
      </Thing>
    </div>
  );
}

function Thing({ label, art, says, said, note, on, children }: { label: string; art: ReactNode; says: ReactNode; said?: string; note: string; on: boolean; children: ReactNode }) {
  const pop = usePopover();
  return (
    <>
      <button type="button" className={cx("hm-thing", on && "on")} aria-haspopup="dialog" aria-label={`${label}: ${said ?? says}, ${note}`} {...pop.button}>
        <span className="hm-art">{art}</span>
        <b>{says}</b>
        <span className="hm-thing-note">{note}</span>
      </button>
      <Panel label={label} pop={pop}>
        {children}
      </Panel>
    </>
  );
}

const Panel = ({ label, pop, children }: { label: string; pop: ReturnType<typeof usePopover>; children: ReactNode }) => (
  <div {...pop.panel} className="pop hm-pop" role="dialog" aria-label={label}>
    <div className="hm-sheet-top">
      <h2 className="shead">{label}</h2>
      <button type="button" className="chip" onClick={pop.close}>
        done
      </button>
    </div>
    <div className="hm-pop-in">{children}</div>
  </div>
);

// The list's order, by the tabs. Phones have room for the drawing only.
export function SortBy({ value, trips, onPick }: { value: Sort; trips: boolean; onPick: (sort: Sort) => void }) {
  const pop = usePopover();
  return (
    <>
      <button type="button" className={cx("hm-sortby", value !== SORTS[0] && "on")} aria-haspopup="dialog" aria-label={`sort: ${SORTED[value]}`} {...pop.button}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h16M4 12h11M4 17h6" />
        </svg>
        <span>{SORTED[value]}</span>
      </button>
      <Panel label="sort" pop={pop}>
        <div className="hm-row chips">
          {SORTS.filter(o => trips || o === value || o !== "shortest trips").map(o => (
            <Chip key={o} on={o === value} onClick={() => onPick(o)}>
              {SORTED[o].replace(" first", "")}
            </Chip>
          ))}
        </div>
      </Panel>
    </>
  );
}

// Anywhere that isn't in the list.
function Pin({ onPick }: { onPick: (place: string) => void }) {
  const [text, setText] = useState("");
  const lost = text.trim() !== "" && !placeAt(text);
  return (
    <label className="hm-row side">
      <span>or a pin</span>
      <span>
        <input
          className="input"
          value={text}
          maxLength={1000}
          placeholder="google maps link"
          onChange={e => {
            setText(e.target.value);
            if (!placeAt(e.target.value)) return;
            onPick(e.target.value.trim());
            setText("");
          }}
        />
        {lost && <span className="hint">needs a full link to somewhere around Vancouver, or a point like 49.27, -123.12</span>}
      </span>
    </label>
  );
}

// A date typed or spun to counts once it's settled, not at every step.
function FreeBy({ value, onPick }: { value: string | null; onPick: (day: string | null) => void }) {
  const [draft, setDraft] = useState(value ?? "");
  const settle = useLatest(() => {
    if (draft !== (value ?? "") && (!draft || draft >= "2000")) onPick(draft || null);
  });
  useEffect(() => {
    const timer = setTimeout(() => settle.current(), 900);
    return () => clearTimeout(timer);
  }, [draft, settle]);
  return <DateInput className="input" value={draft} onChange={e => setDraft(e.target.value)} onBlur={() => settle.current()} />;
}

// "At least this many", with someone who hops over to the one you press.
function Perch({ label, who, value, options, onPick }: { label: string; who: "gull" | "whale"; value: number; options: number[]; onPick: (n: number) => void }) {
  const at = options.indexOf(value);
  return (
    <div className="hm-row" role="group" aria-label={`${label}, at least`}>
      <p>
        {label} <b>{value} or more</b>
      </p>
      <div className="hm-perch" style={{ "--n": options.length, "--at": at } as CSSProperties}>
        <span className="hm-who" aria-hidden="true">
          <i key={at} className={who} />
        </span>
        {options.map(n => (
          <button key={n} type="button" aria-pressed={n === value} onClick={() => n !== value && onPick(n)}>
            {n}+
          </button>
        ))}
      </div>
    </div>
  );
}

// ---- the drawings, each standing on the waterline at the bottom of its box ----

const Bed = () => (
  <svg viewBox="0 0 56 38" aria-hidden="true">
    <path d="M6 8v28M50 20v16" stroke="#8a6a44" strokeWidth="3" strokeLinecap="round" />
    <path d="M6 24h44v8H6Z" fill="#c99f68" />
    <path d="M7.5 18h42.5v8H7.5Z" fill="#fff" stroke="#8a857c" strokeWidth=".8" />
    <path d="M22 17c8-3 20-2 28.5 0v11c-9 1.5-20 1.5-28.5 0Z" fill="#e8664f" />
    <path d="M22 17c2.5-1 5-1.5 7-1.7v13.5c-2.5-.1-5-.4-7-.8Z" fill="#f4b17c" />
    <rect x="9" y="12.5" width="12" height="7" rx="3" fill="#fff" stroke="#8a857c" strokeWidth=".8" />
  </svg>
);

const Tub = () => (
  <svg viewBox="0 0 56 38" aria-hidden="true">
    <path d="M45 19V8c0-4-6-4-6 0" fill="none" stroke="#8a857c" strokeWidth="2" strokeLinecap="round" />
    <circle cx="15" cy="15" r="4.5" fill="#d8ecf5" stroke="#6688a6" strokeWidth=".8" />
    <circle cx="22" cy="12.5" r="5.5" fill="#eaf6fb" stroke="#6688a6" strokeWidth=".8" />
    <circle cx="29" cy="15.5" r="4" fill="#d8ecf5" stroke="#6688a6" strokeWidth=".8" />
    <circle cx="27" cy="5" r="1.6" fill="none" stroke="#6688a6" strokeWidth=".8" />
    <path d="M6 18h44c0 11-5 16-12 16H18C11 34 6 29 6 18Z" fill="#fff" stroke="#46616f" strokeWidth="1.1" />
    <path d="M4 17.5h48" stroke="#46616f" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M15 34l-2 3.5M41 34l2 3.5" stroke="#f0a43a" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
);

const Buoy = () => (
  <svg viewBox="0 0 56 38" aria-hidden="true">
    <path d="M17 38l3-10h16l3 10Z" fill="#e8664f" />
    <path d="M18.2 34h19.6l-.9-3H19.1Z" fill="#fff" />
    <path d="M28 28v-5" stroke="#46616f" strokeWidth="2" />
    <rect x="17" y="2" width="22" height="21" rx="3" fill="#fff" stroke="#46616f" strokeWidth="1.1" />
    <path d="M17 8.5V5a3 3 0 0 1 3-3h16a3 3 0 0 1 3 3v3.5Z" fill="#6688a6" />
    <path d="M21.5 13h3M26.5 13h3M31.5 13h3M21.5 18h3" stroke="#8a857c" strokeWidth="2" strokeLinecap="round" />
    <circle cx="28" cy="18" r="2.6" fill="#e8664f" />
  </svg>
);

const Crate = () => (
  <svg viewBox="0 0 56 38" aria-hidden="true">
    <path d="M18 18c-3-6 1-11 5-9s1 6 4 9" fill="#5d9b62" />
    <circle cx="33" cy="13" r="6" fill="#f0a43a" />
    <path d="M38 18l3-10 4 1.5-2 9" fill="#b56aa8" />
    <path d="M9 17h38l-3 20H12Z" fill="#c99f68" stroke="#8a6a44" strokeWidth="1.1" strokeLinejoin="round" />
    <path d="M10 23.5h36M11 30h34" stroke="#8a6a44" strokeWidth="1.1" />
    <path d="M18 17l1.5 20M38 17l-1.5 20" stroke="#8a6a44" strokeWidth="1.1" />
  </svg>
);
