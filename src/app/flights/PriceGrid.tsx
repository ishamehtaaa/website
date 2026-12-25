"use client";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Out } from "@/components/Out";
import { cx, plural } from "@/lib/text";
import type { FlexPoint, Trip } from "@/server/flights";
import { addDays, fmt, md, wd } from "./days";

const PLACES_SHOWN = 4; // a trip's cheapest places, before "N more places"

const cheapestOf = (points: FlexPoint[]) => points.reduce<FlexPoint | undefined>((a, b) => (a && a.price_num <= b.price_num ? a : b), undefined);

// The trip's prices: one row per place, one column per day you could leave
// (same number of nights). Two things stand out, the cheapest fare and your
// own dates. Tapping a price says what it is, under its row. The cheapest
// starts out picked, so the grid explains itself.
export function PriceGrid({ trip: w, today, names }: { trip: Trip; today: string; names: Record<string, ReactNode> }) {
  const wrap = useRef<HTMLDivElement>(null);
  const shifts = Array.from({ length: w.flex_days * 2 + 1 }, (_, i) => i - w.flex_days);
  const rows = w.fares
    .map(f => ({ f, key: `${f.origin}-${f.dest}`, points: f.flex ?? [], best: cheapestOf(f.flex ?? []) }))
    .sort((a, b) => (a.best?.price_num ?? Infinity) - (b.best?.price_num ?? Infinity));
  const top = rows[0]?.best;
  const [picked, setPicked] = useState(top ? { key: rows[0].key, shift: top.shift } : null);

  // more days than fit on a phone: start with your own dates in the middle
  useLayoutEffect(() => {
    const box = wrap.current!;
    const card = box.closest("details");
    const center = () => {
      const mine = box.querySelector<HTMLElement>(".ph.zero");
      if (mine && box.scrollWidth > box.clientWidth) box.scrollLeft = mine.offsetLeft - (box.clientWidth - mine.offsetWidth) / 2;
    };
    center();
    // nothing has a size until the card is opened
    card?.addEventListener("toggle", center, { once: !card.open });
    return () => card?.removeEventListener("toggle", center);
  }, []);

  const shown = rows.map(({ f, key, points, best }) => {
    const at = new Map(points.map(p => [p.shift, p]));
    const open = picked?.key === key ? at.get(picked.shift) : undefined;
    return (
      <div key={key} className="pplace">
        <div className="prow">
          <span className="pdest">
            <span className="dn">{names[f.dest] ?? f.dest_name}</span>
            {best && (
              <span className="pbest">
                from <b>{best.price}</b>
              </span>
            )}
          </span>
          {shifts.map(s => {
            const p = at.get(s);
            if (!p) return <span key={s} className="pc" aria-hidden="true" />;
            return (
              <button
                key={s}
                type="button"
                className={cx("pc", s === 0 && "zero", p === top && "top")}
                aria-pressed={p === open}
                aria-label={`${f.dest_name}, ${wd(p.depart)} ${md(p.depart)}, ${p.price}`}
                onClick={() => setPicked({ key, shift: s })}
              >
                <Price n={p.price_num} />
              </button>
            );
          })}
        </div>
        {open && <Picked p={open} best={open === top} mine={open.shift === 0} />}
      </div>
    );
  });

  return (
    <div className="pgrid-wrap" ref={wrap}>
      <div className={cx("pgrid", shifts.length > 11 ? "swipe" : shifts.length > 7 && "wide")} style={{ "--n": shifts.length } as React.CSSProperties}>
        <div className="prow phead">
          <span className="pdest">leaving</span>
          {shifts.map((s, i) => {
            const d = addDays(w.depart, s);
            return (
              <span key={s} className={cx("ph", s === 0 && "zero", d < today && "past")}>
                <span className="phw">{wd(d)}</span>
                <span className="phd">{i === 0 || d.slice(8) === "01" ? md(d) : fmt(d, { day: "numeric" })}</span>
              </span>
            );
          })}
        </div>
        {shown.slice(0, PLACES_SHOWN)}
        {shown.length > PLACES_SHOWN && (
          <details className="fold">
            <summary>{plural(shown.length - PLACES_SHOWN, "more place")}</summary>
            {shown.slice(PLACES_SHOWN)}
          </details>
        )}
      </div>
    </div>
  );
}

// The picked price in words: when, how it compares, and where to buy it.
function Picked({ p, best, mine }: { p: FlexPoint; best: boolean; mine: boolean }) {
  const notes = [best && "cheapest", mine && "your dates", p.is_deal && "a deal", p.usual && `usually ${p.usual}`].filter(Boolean);
  return (
    <div className="ppick" aria-live="polite">
      <span>
        <b>{p.price}</b> {wd(p.depart)} {md(p.depart)} → {wd(p.return)} {md(p.return)}
        {notes.length > 0 && <span className="pnotes">{notes.join(" · ")}</span>}
      </span>
      <Out className="textlink" href={p.link}>
        Google Flights ↗
      </Out>
    </div>
  );
}

// "1,611", with the comma in its own span so tight phone grids can drop it
function Price({ n }: { n: number }) {
  const [head, ...rest] = Math.round(n).toLocaleString("en").split(",");
  return (
    <span>
      {head}
      {rest.map((r, i) => (
        <span key={i}>
          <span className="comma">,</span>
          {r}
        </span>
      ))}
    </span>
  );
}
