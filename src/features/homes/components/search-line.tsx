"use client";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Chip } from "@/components/chips";
import { DateInput } from "@/components/date-input";
import { freeName, freeShort } from "@/features/homes/lib/say";
import { FEATURES, type Feature } from "@/features/homes/lib/types";
import { byFree, SORTS, type Search, type Sort, type View } from "@/features/homes/lib/view";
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

const whenOf = (s: Asked, v: View) =>
  v.free.length > 2 ? `free any of ${v.free.length} times` : v.free.length ? `free ${v.free.map((f, i) => (f === "now" || f === "unsaid" ? freeName(f) : `${/^\d/.test(v.free[i - 1] ?? "") ? "" : "in "}${freeShort(f)}`)).join(" or ")}` : s.moveIn ? `free by ${dayText(s.moveIn).replace(/, \d{4}$/, "")}` : "free any time";
const SORTED: Record<Sort, string> = { "best first": "best first", "move-in": "soonest first", newest: "newest first", cheapest: "cheapest first", closest: "closest first", biggest: "biggest first" };

// The whole search and every filter, as one sentence. Pressing a word with a
// wave under it opens its controls: under the word, or from the bottom of a phone.
// They apply right away. Rent is on the shore (shore.tsx).
export function SearchLine({
  count,
  asked: s,
  usual,
  view,
  places,
  areas,
  has,
  frees,
  counts,
  onAsk,
  onChange,
}: {
  count: number;
  asked: Asked;
  usual: Asked;
  view: View;
  places: string[];
  areas: string[];
  has: Feature[]; // the extras worth offering
  frees: string[]; // and the move-in months
  counts: Map<string, number>; // how many homes each has
  onAsk: (part: Search) => void;
  onChange: (part: Partial<View>) => void;
}) {
  const far = upTo(FAR, s.radiusKm, usual.radiusKm);
  const changed = (...keys: (keyof Search)[]) => keys.some(k => s[k] !== usual[k]);
  const extras = [view.has.length > 2 ? `${view.has.length} extras` : view.has.join(" and "), view.fresh && "posted today"].filter(Boolean).join(", ");
  return (
    <div className="hm-say" role="group" aria-label="search">
      <b>{count}</b> {count === 1 ? "home" : "homes"} with{" "}
      <Word label="beds and baths" says={`${s.minBeds}+ beds and ${s.minBaths}+ baths`} on={changed("minBeds", "minBaths")}>
        <Perch label="bedrooms" who="gull" value={s.minBeds} options={upTo(BEDS, s.minBeds)} onPick={minBeds => onAsk({ minBeds })} />
        <Perch label="bathrooms" who="whale" value={s.minBaths} options={upTo(BATHS, s.minBaths)} onPick={minBaths => onAsk({ minBaths })} />
      </Word>{" "}
      {view.area ? "in" : "within"}{" "}
      <Word label="where" says={view.area ?? `${s.radiusKm} km of ${s.place}`} on={view.area !== null || changed("radiusKm", "place")}>
        <Slide label="distance" names={["how far"]} show={([i]) => `within ${far[i]} km`} value={[far.indexOf(s.radiusKm)]} max={far.length - 1} step={1} onPick={([i]) => onAsk({ radiusKm: far[i] })}>
          <span className="hm-turtle" />
        </Slide>
        <label className="hm-row side">
          <span>from</span>
          <select className="input" value={s.place} onChange={e => onAsk({ place: e.target.value })}>
            {[...new Set([usual.place, s.place, ...places])].map(p => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="hm-row side">
          <span>only in</span>
          <select className="input" value={view.area ?? ""} onChange={e => onChange({ area: e.target.value || null })}>
            <option value="">any area</option>
            {areas.map(a => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
      </Word>{" "}
      <Word label="move-in" says={whenOf(s, view)} on={view.free.length > 0 || changed("moveIn")}>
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
      </Word>{" "}
      {view.has.length ? "with " : view.fresh ? "" : "with or without "}
      <Word label="must have" says={extras || "extras"} on={extras !== ""}>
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
      </Word>{" "}
      <Word last label="sort" says={SORTED[view.sort]} on={view.sort !== SORTS[0]}>
        <div className="hm-row chips">
          {SORTS.map(o => (
            <Chip key={o} on={o === view.sort} onClick={() => onChange({ sort: o })}>
              {SORTED[o].replace(" first", "")}
            </Chip>
          ))}
        </div>
      </Word>
    </div>
  );
}

function Word({ label, says, on, last = false, children }: { last?: boolean; label: string; says: string; on: boolean; children: ReactNode }) {
  const pop = usePopover();
  return (
    <>
      <span className="hm-bit">
        <button type="button" className={cx("hm-word", on && "on")} aria-haspopup="dialog" aria-label={`${label}: ${says}`} {...pop.button}>
          {says}
        </button>
        {!last && ","}
      </span>
      <div {...pop.panel} className="pop hm-pop" role="dialog" aria-label={label}>
        <div className="hm-sheet-top">
          <h2 className="shead">{label}</h2>
          <button type="button" className="chip" onClick={pop.close}>
            done
          </button>
        </div>
        <div className="hm-pop-in">{children}</div>
      </div>
    </>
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
