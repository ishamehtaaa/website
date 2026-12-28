"use client";
import { useEffect, useRef, useState } from "react";
import { Out } from "@/components/Out";
import { cx } from "@/lib/text";
import type { FlexPoint } from "@/server/flights";
import { addDays, fmt, md, wd } from "./days";

/** A priced day, and the airport it's from when a trip has more than one. */
export type DayPoint = FlexPoint & { from?: string };

// One place's prices: a cell per day you could leave (same number of nights),
// your own dates outlined and the cheapest filled in. Tapping a day says what
// it is and where to buy it. The cheapest starts out picked.
export function DayPrices({ depart, flex, points, best }: { depart: string; flex: number; points: DayPoint[]; best: DayPoint }) {
  const box = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(best.shift);
  const at = new Map(points.map(p => [p.shift, p]));
  const picked = at.get(shift) ?? best;

  // more days than fit: start with the cheapest in the middle, once the place
  // is opened (nothing has a size before that)
  useEffect(() => {
    const el = box.current!;
    const seen = new ResizeObserver(() => {
      if (!el.clientWidth) return;
      const top = el.querySelector<HTMLElement>(".top");
      if (top) el.scrollLeft = top.offsetLeft - el.offsetLeft - (el.clientWidth - top.offsetWidth) / 2;
      seen.disconnect();
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const notes = [
    picked.from && `from ${picked.from}`,
    picked.shift === 0 && "your dates",
    picked.is_deal && "a deal",
    picked.usual && `usually ${picked.usual}`,
  ].filter(Boolean);

  return (
    <div>
      <div className="dstrip" ref={box} role="group" aria-label="day you leave">
        {Array.from({ length: flex * 2 + 1 }, (_, i) => i - flex).map((s, i) => {
          const p = at.get(s);
          const d = addDays(depart, s);
          const day = (
            <>
              <span className="dw">{wd(d)}</span>
              <span className="dw">{i === 0 || d.slice(8) === "01" ? md(d) : fmt(d, { day: "numeric" })}</span>
            </>
          );
          if (!p)
            return (
              <span key={s} className="dcell" title="no price">
                {day}
                <span>·</span>
              </span>
            );
          return (
            <button
              key={s}
              type="button"
              className={cx("dcell", s === 0 && "mine", s === best.shift && "top")}
              aria-pressed={p === picked}
              aria-label={`${wd(d)} ${md(d)}, ${p.price}`}
              onClick={() => setShift(s)}
            >
              {day}
              <b>{Math.round(p.price_num).toLocaleString("en")}</b>
            </button>
          );
        })}
      </div>
      <div className="dpick" aria-live="polite">
        <span>
          <b>{picked.price}</b> {wd(picked.depart)} {md(picked.depart)} → {wd(picked.return)} {md(picked.return)}
          {notes.length > 0 && <span className="dnotes">{notes.join(" · ")}</span>}
        </span>
        <Out className="textlink" href={picked.link}>
          Google Flights ↗
        </Out>
      </div>
    </div>
  );
}
