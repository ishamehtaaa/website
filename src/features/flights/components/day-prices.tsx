"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { HaulIcon } from "@/components/haul-icon";
import { Out } from "@/components/out";
import { cx } from "@/lib/text";
import type { FlexPoint } from "@/features/flights/server/flights";
import { addDays } from "@/lib/dates";
import { BookedIt } from "./trip-booked";
import { fmt, offBy, versusUsual, wd, wmd } from "@/features/flights/lib/days";

/** A priced day, and the airport it's from when a trip has more than one. */
export type DayPoint = FlexPoint & { from?: string };

// The sea, in px: how high it is on the dearest day and the cheapest, and all
// the way down past the dates written in it.
const HIGH = 34;
const LOW = 80;
const DEEP = 144;
// a spread smaller than this share of the cheapest price makes smaller waves,
// so C$10 between two days doesn't look like a storm
const FULL_SWELL = 0.25;

// One place's prices as a tide: a day you could leave every so often along the
// shore (same number of nights), the water as high as its price. Cheap is low
// tide. The boat is on the day that's picked, the cheapest to begin with, and
// the lines above say how good its price is, which days those are and what your
// own dates cost, with where to buy it and the plan beside. A price is only
// written on the shore where it changes.
export function DayPrices({
  depart,
  flex,
  points,
  best,
  plan,
  place,
}: {
  depart: string;
  flex: number;
  points: DayPoint[];
  best: DayPoint;
  plan: ReactNode;
  /** when it's mine to say I've booked it */
  place?: { code: string; name: string };
}) {
  const box = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(best.shift);
  const at = new Map(points.map(p => [p.shift, p]));
  const picked = at.get(shift) ?? best;
  const days = flex * 2 + 1;
  const first = Math.min(0, ...at.keys()); // the first day with its date written, so it says the month

  const prices = points.map(p => p.price_num);
  const min = Math.min(...prices);
  const swell = Math.max(Math.max(...prices) - min, min * FULL_SWELL) || 1;
  const level = (p: DayPoint) => LOW - ((p.price_num - min) / swell) * (LOW - HIGH);
  const across = (p: DayPoint) => p.shift + flex + 0.5;
  const inOrder = [...points].sort((a, b) => a.shift - b.shift);
  const sea = tide(inOrder.map(p => [across(p), level(p)]), days);
  const same = new Set(inOrder.filter((p, i) => p.price_num === inOrder[i - 1]?.price_num));

  // more days than fit: start with the cheapest in the middle, once the place
  // is opened (nothing has a size before that)
  useEffect(() => {
    const el = box.current!;
    const seen = new ResizeObserver(() => {
      if (!el.clientWidth) return;
      const top = el.querySelector<HTMLElement>(".top");
      if (top) el.scrollLeft = top.offsetLeft - (el.clientWidth - top.offsetWidth) / 2;
      seen.disconnect();
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const versus = versusUsual(picked);
  const yours = at.get(0);

  return (
    <div>
      <div className="dpick" aria-live="polite">
        <div className="dbuy">
          <b className="amount">{picked.price}</b>
          {versus && (
            <span className={picked.is_deal ? "deal" : undefined} title={picked.usual ? `usually ${picked.usual}` : undefined}>
              {versus}
            </span>
          )}
          <span className="dact">
            <Out className="btn primary" href={picked.link} title="on Google Flights">
              book
            </Out>
            {plan}
            {place && <BookedIt key={picked.shift} trip={depart} {...place} depart={picked.depart} return_on={picked.return} />}
          </span>
        </div>
        <p>
          <span className="dwhen">
            {wmd(picked.depart)} to {wmd(picked.return)}
          </span>
          , {picked.shift === 0 ? "your dates" : offBy(picked.shift)}
          {picked.from && `, from ${picked.from}`}
        </p>
        {!yours && <p>no price found for your dates</p>}
        {yours && picked !== yours && (
          <p>
            your dates are{" "}
            <button type="button" className="textlink" onClick={() => setShift(0)}>
              {yours.price}
            </button>
          </p>
        )}
      </div>
      <div className="dsea" ref={box} role="group" aria-label="day you leave">
        <div className="dwater" style={{ "--days": days, height: DEEP } as React.CSSProperties}>
          <svg viewBox={`0 0 ${days} ${DEEP}`} preserveAspectRatio="none" aria-hidden="true">
            <path className="w-deep" d={`${sea.all}V${DEEP}H0Z`} />
            <path className="w-guess" d={sea.guessed} />
            <path className="w-foam" d={sea.known} />
          </svg>
          <span className="dboat" style={{ left: `${(across(picked) / days) * 100}%`, top: level(picked) }}>
            <HaulIcon haul="medium" />
          </span>
          {Array.from({ length: days }, (_, i) => i - flex).map(s => {
            const p = at.get(s);
            const d = addDays(depart, s);
            const day = (
              <span className="dday">
                <span>{wd(d)}</span>
                <span className="dnum">{s === first || d.slice(8) === "01" ? fmt(d, { month: "short", day: "numeric" }) : fmt(d, { day: "numeric" })}</span>
                {s === 0 && <span className="dmine">your dates</span>}
              </span>
            );
            // a day with no price has nothing to say, unless it's yours
            if (!p)
              return (
                <span key={s} className="dcol">
                  {s === 0 && day}
                </span>
              );
            return (
              <button
                key={s}
                type="button"
                className={cx("dcol", s === best.shift && "top", same.has(p) && "same")}
                aria-pressed={p === picked}
                aria-label={`${wmd(d)}, ${p.price}`}
                onClick={() => setShift(s)}
              >
                <span className="dprice" style={{ top: level(p) }}>
                  {Math.round(p.price_num).toLocaleString("en")}
                </span>
                {day}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// The water's edge through every priced day, from shore to shore. It never
// goes above or below the days either side (monotone cubic), so there's no
// high tide drawn where there isn't one. `known` joins days next to each
// other; `guessed` is the stretch over days with no price.
function tide(pts: [number, number][], width: number) {
  const slope = pts.slice(1).map(([x, y], i) => (y - pts[i][1]) / (x - pts[i][0]));
  const lean = pts.map((_, i) => {
    const a = slope[i - 1];
    const b = slope[i];
    return a === undefined || b === undefined || a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  const [x0, y0] = pts[0];
  const [xn, yn] = pts[pts.length - 1];
  let all = `M0 ${y0}H${x0}`;
  // the half day before the first and after the last, if that's all there is
  let known = x0 < 1 ? all : `M${x0} ${y0}`;
  let guessed = x0 < 1 ? "" : all;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const third = (bx - ax) / 3;
    const curve = `C${ax + third} ${ay + lean[i - 1] * third} ${bx - third} ${by - lean[i] * third} ${bx} ${by}`;
    all += curve;
    if (bx - ax > 1) {
      guessed += `M${ax} ${ay}${curve}`;
      known += `M${bx} ${by}`;
    } else known += curve;
  }
  all += `H${width}`;
  if (width - xn < 1) known += `H${width}`;
  else guessed += `M${xn} ${yn}H${width}`;
  return { all, known, guessed };
}
