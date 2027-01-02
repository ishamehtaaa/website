import { EXTRAS, FEATURE_NAMES, type Feature } from "@/features/homes/lib/types";
import { freeWhen } from "@/features/homes/lib/view";
import { cx } from "@/lib/text";
import type { HomeView } from "@/features/homes/server/homes";
import { dollars, freeOn } from "@/features/homes/lib/say";

// A home's facts, drawn. Each always sits in the same spot, so homes compare
// at a glance. The words are in the titles.

const month = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });

// When it's free, as a calendar page: the day, "now" filled in, or a dashed
// blank when the posting doesn't say.
export function MoveIn({ home: h, today }: { home: HomeView; today: string }) {
  const when = freeWhen(h, today);
  const kind = when === "now" || when === "unsaid" ? when : "day";
  return (
    <span className={cx("hm-cal", kind)} role="img" aria-label={freeOn(h, today)} title={freeOn(h, today)}>
      {kind === "day" && <span>{month(h.availableOn!)}</span>}
      <b>{kind === "now" ? "now" : kind === "unsaid" ? "?" : Number(h.availableOn!.slice(8))}</b>
    </span>
  );
}

// How far the rent is from the usual for its bedrooms, when that's a lot.
export function RentGap({ home: h }: { home: HomeView }) {
  if (h.usual === null || !h.price || Math.abs(h.price - h.usual) < h.usual * 0.1) return null;
  const off = h.price - h.usual;
  const words = `${dollars(Math.abs(off))} ${off < 0 ? "under" : "over"} the usual ${h.beds} bed`;
  return (
    <span className={cx("hm-gap", off < 0 && "good")} role="img" aria-label={words} title={words}>
      {off < 0 ? "↓" : "↑"} {dollars(Math.abs(off))}
    </span>
  );
}

const DRAWINGS = {
  close: <path d="M12 21.5C8 17 5 13.4 5 9.8a7 7 0 0 1 14 0c0 3.6-3 7.2-7 11.7ZM12 12.2a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />,
  space: <path d="M4 9.5V4h5.5M20 14.5V20h-5.5M4.5 4.5l15 15" />,
  laundry: <path d="M5 3h14v18H5ZM5 7.5h14M8 5.2h.1M12 18a3.7 3.7 0 1 0 0-7.4 3.7 3.7 0 0 0 0 7.4Z" />,
  parking: <path d="M3 17v-4.5l2.2-1L7.4 6.5h9.2l2.2 5 2.2 1V17ZM5.5 11.5h13M6 17v2.5M18 17v2.5M6.8 14.3h.1M17.1 14.3h.1" />,
  pets: <path d="M12 12.5c-2.3 0-4.8 2.7-4.8 5 0 1.7 1.3 2.5 2.6 2.2 1.5-.4 2.9-.4 4.4 0 1.3.3 2.6-.5 2.6-2.2 0-2.3-2.5-5-4.8-5ZM5.2 13.5a1.6 1.9 0 1 0 0-3.8 1.6 1.9 0 0 0 0 3.8ZM9.3 9a1.6 2.1 0 1 0 0-4.2 1.6 2.1 0 0 0 0 4.2ZM14.7 9a1.6 2.1 0 1 0 0-4.2 1.6 2.1 0 0 0 0 4.2ZM18.8 13.5a1.6 1.9 0 1 0 0-3.8 1.6 1.9 0 0 0 0 3.8Z" />,
  furnished: <path d="M6 11V7.5A2.5 2.5 0 0 1 8.5 5h7A2.5 2.5 0 0 1 18 7.5V11M3 12.5a2 2 0 0 1 4 0V14h10v-1.5a2 2 0 0 1 4 0V18H3ZM5.5 18v2M18.5 18v2" />,
  ac: <path d="M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8M9.5 4L12 6.3 14.5 4M9.5 20l2.5-2.3 2.5 2.3" />,
  fresh: <path d="M2.5 18h19M6.5 18a5.5 5.5 0 0 1 11 0M12 5v3M4.3 10.3l1.9 1.9M19.7 10.3l-1.9 1.9M7 21.5h10" />,
};
export const Icon = ({ of }: { of: keyof typeof DRAWINGS }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {DRAWINGS[of]}
  </svg>
);

// How far (until there are trips to show), how big, and what's in it. Filled in where it beats most homes.
// On a card, pressing an extra keeps only the homes that have it.
export function Facts({ home: h, has = [], onHas }: { home: HomeView; has?: Feature[]; onHas?: (f: Feature) => void }) {
  const close = h.ticks.includes("close");
  const space = h.ticks.includes("space");
  const good = cx(h.ticks.includes("extras") && "good");
  return (
    <ul className="hm-facts">
      {!h.trips.length && (
        <li className={cx(close && "good")} title={close ? "closer than most" : "distance"}>
          <Icon of="close" />
          {h.km.toFixed(1)} km
        </li>
      )}
      {h.sqft !== null && h.sqft > 0 && (
        <li className={cx(space && "good")} title={space ? "bigger than most" : "size"}>
          <Icon of="space" />
          {h.sqft.toLocaleString("en-US")} sq ft
        </li>
      )}
      {EXTRAS.filter(f => h.features.includes(f)).map(f =>
        onHas ? (
          <li key={f}>
            <button
              type="button"
              className={cx("hm-extra", good)}
              aria-pressed={has.includes(f)}
              aria-label={`only homes with ${FEATURE_NAMES[f]}`}
              title={has.includes(f) ? `${FEATURE_NAMES[f]}, press to stop filtering` : `${FEATURE_NAMES[f]}, press to see only these`}
              onClick={() => onHas(f)}
            >
              <Icon of={f} />
            </button>
          </li>
        ) : (
          <li key={f} className={good} role="img" aria-label={FEATURE_NAMES[f]} title={FEATURE_NAMES[f]}>
            <Icon of={f} />
          </li>
        ),
      )}
    </ul>
  );
}
