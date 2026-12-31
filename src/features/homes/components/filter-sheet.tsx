"use client";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Chip } from "@/components/chips";
import { DateInput } from "@/components/date-input";
import { dollars, freeName, freeShort } from "@/features/homes/lib/say";
import { FEATURES, type Feature } from "@/features/homes/lib/types";
import { byFree, type Search, type View } from "@/features/homes/lib/view";
import { dayText } from "@/lib/dates";
import { flip } from "@/lib/lists";
import { cx } from "@/lib/text";
import { Icon } from "./facts";

type Asked = Required<Search>;
const BEDS = [1, 2, 3, 4, 5];
const BATHS = [1, 1.5, 2, 2.5, 3, 4];
const FAR = [1, 2, 3, 5, 8, 10, 15, 25];
const upTo = (steps: number[], ...own: number[]) => [...new Set([...steps, ...own])].sort((a, b) => a - b);

const nameOf = (f: string) => (f === "now" || f === "unsaid" ? freeName(f) : freeShort(f));
const whenOf = (s: Asked, v: View) => (v.free.length ? v.free.map(nameOf).join(" or ") : s.moveIn ? `by ${dayText(s.moveIn)}` : "any time");
const extrasOf = (v: View) => [...v.has, ...(v.fresh ? ["new today"] : [])].join(", ");

// What's being looked for, in two short lines.
export const summary = (s: Asked, v: View) => [
  `${s.minBeds}+ bed, ${s.minBaths}+ bath, to ${dollars(s.maxRent)}`,
  [extrasOf(v), v.area ?? `${s.radiusKm} km of ${s.place}`, whenOf(s, v).replace(/, \d{4}$/, "")].filter(Boolean).join(", "),
];

// The search and filters on a phone: a line for each, saying what it's set to.
// Pressing one opens its controls and closes the last. They all apply right away.
export function FilterSheet({
  asked: s,
  usual,
  view,
  places,
  areas,
  has,
  frees,
  onAsk,
  onChange,
}: {
  asked: Asked;
  usual: Asked;
  view: View;
  places: string[];
  areas: string[];
  has: Feature[]; // the extras worth offering
  frees: string[]; // and the move-in months
  onAsk: (part: Search) => void;
  onChange: (part: Partial<View>) => void;
}) {
  const [open, setOpen] = useState<string | null>("beds and baths");
  const far = upTo(FAR, s.radiusKm, usual.radiusKm);
  const changed = (...keys: (keyof Search)[]) => keys.some(k => s[k] !== usual[k]);
  const part = (label: string, says: string, on: boolean, controls: ReactNode) => (
    <section className="hm-part">
      <button type="button" className="hm-part-top" aria-expanded={open === label} onClick={() => setOpen(open === label ? null : label)}>
        <span>{label}</span>
        <b className={cx(on && "on")}>{says}</b>
      </button>
      {open === label && <div className="hm-part-in">{controls}</div>}
    </section>
  );
  return (
    <div className="hm-rows">
      {part(
        "beds and baths",
        `${s.minBeds}+ bed, ${s.minBaths}+ bath`,
        changed("minBeds", "minBaths"),
        <>
          <Perch label="bedrooms" who="gull" value={s.minBeds} options={upTo(BEDS, s.minBeds)} onPick={minBeds => onAsk({ minBeds })} />
          <Perch label="bathrooms" who="whale" value={s.minBaths} options={upTo(BATHS, s.minBaths)} onPick={minBaths => onAsk({ minBaths })} />
        </>,
      )}
      {part(
        "rent",
        `${dollars(s.minRent)} to ${dollars(s.maxRent)}`,
        changed("minRent", "maxRent"),
        <Slide
          label="a month"
          names={["lowest rent", "highest rent"]}
          show={([low, high]) => `${dollars(low)} to ${dollars(high)}`}
          value={[s.minRent, s.maxRent]}
          max={Math.max(10_000, s.maxRent)}
          step={250}
          gap={500}
          onPick={([minRent, maxRent]) => onAsk({ minRent, maxRent })}
        >
          <Boat />
        </Slide>,
      )}
      {part(
        "where",
        view.area ?? `${s.radiusKm} km of ${s.place}`,
        view.area !== null || changed("radiusKm", "place"),
        <>
          <Slide
            label="distance"
            names={["how far"]}
            show={([i]) => `within ${far[i]} km`}
            value={[far.indexOf(s.radiusKm)]}
            max={far.length - 1}
            step={1}
            onPick={([i]) => onAsk({ radiusKm: far[i] })}
          >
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
        </>,
      )}
      {part(
        "move-in",
        whenOf(s, view),
        view.free.length > 0 || changed("moveIn"),
        <>
          <label className="hm-row side">
            <span>free by</span>
            <DateInput className="input" value={s.moveIn ?? ""} onChange={e => onAsk({ moveIn: e.target.value || null })} />
          </label>
          {frees.length > 0 && (
            <div className="hm-row" role="group" aria-label="only homes free">
              <p>only homes free</p>
              <div className="hm-when">
                {frees.map(f => (
                  <button key={f} type="button" className={cx("hm-page", f === "unsaid" && "unsaid")} aria-pressed={view.free.includes(f)} aria-label={freeName(f)} onClick={() => onChange({ free: flip(view.free, f).sort(byFree) })}>
                    <b>{freeShort(f)}</b>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>,
      )}
      {part(
        "must have",
        extrasOf(view) || "anything",
        view.has.length > 0 || view.fresh,
        <div className="hm-row chips" role="group" aria-label="must have">
          {has.map(f => (
            <Chip key={f} on={view.has.includes(f)} onClick={() => onChange({ has: FEATURES.filter(x => flip(view.has, f).includes(x)) })}>
              <Icon of={f} />
              {f}
            </Chip>
          ))}
          <Chip on={view.fresh} onClick={() => onChange({ fresh: !view.fresh })}>
            <Icon of="fresh" />
            new today
          </Chip>
        </div>,
      )}
    </div>
  );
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

// A slider with one or two ends. What's dragged is drawn over see-through
// range inputs, and leans the way it's going. It's picked when you let go.
function Slide({
  label,
  names,
  show,
  value,
  max,
  step,
  gap = 0,
  onPick,
  children,
}: {
  label: string;
  names: string[]; // one for each end
  show: (value: number[]) => string;
  value: number[];
  max: number;
  step: number;
  gap?: number; // how close the ends can get
  onPick: (value: number[]) => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(value);
  const [lean, setLean] = useState<{ end: number; by: number } | null>(null);
  // set from elsewhere, like a reset
  const [last, setLast] = useState(value.join());
  if (last !== value.join()) {
    setLast(value.join());
    setNow(value);
  }

  // React's onChange is every step of the drag. The browser's own is letting go
  useEffect(() => {
    const el = box.current!;
    const done = () => {
      setLean(null);
      if (now.join() !== value.join()) onPick(now);
    };
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  });

  function drag(end: number, to: number) {
    const v = names.length === 1 ? to : end === 0 ? Math.min(to, now[1] - gap) : Math.max(to, now[0] + gap);
    if (v === now[end]) return;
    setLean({ end, by: v > now[end] ? 1 : -1 });
    setNow(now.map((n, i) => (i === end ? v : n)));
  }
  const from = names.length === 1 ? 0 : now[0] / max;
  const to = now.at(-1)! / max;
  return (
    <div className="hm-row">
      <p>
        {label} <b>{show(now)}</b>
      </p>
      <div className="hm-slide" ref={box} style={{ "--from": from, "--to": to } as CSSProperties}>
        {names.map((name, i) => (
          <span key={name} className="hm-end" style={{ "--p": now[i] / max, "--lean": lean?.end === i ? lean.by : 0 } as CSSProperties} aria-hidden="true">
            {children}
          </span>
        ))}
        {names.map((name, i) => (
          <input key={name} type="range" aria-label={name} aria-valuetext={show(now)} min={0} max={max} step={step} value={now[i]} onChange={e => drag(i, Number(e.target.value))} />
        ))}
      </div>
    </div>
  );
}

const Boat = () => (
  <svg viewBox="0 0 30 30" width="30" height="30">
    <path d="M14 3v18" stroke="#8a6a44" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M15.5 4.5C21 8 23.5 12.5 24 18H15.5Z" fill="#e8664f" />
    <path d="M12.5 7.5C9 10.5 7 14 6.5 18h6Z" fill="#f4b17c" />
    <path d="M3 20.5h24c-1 4-3.5 6.5-7 6.5H9.5C6 27 4 24.5 3 20.5Z" fill="#fff" stroke="#46616f" strokeWidth="1" strokeLinejoin="round" />
  </svg>
);
