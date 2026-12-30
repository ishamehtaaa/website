"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { attempt } from "@/components/Flash";
import { LocalDate } from "@/components/LocalDate";
import { Out } from "@/components/Out";
import { Tabs } from "@/components/Tabs";
import { TopBar } from "@/components/TopBar";
import { FEATURE_NAMES } from "@/homes/types";
import { api } from "@/lib/api";
import type { HomeSettings } from "@/homes/types";
import type { HomesState, HomeView } from "@/server/homes";
import { HomesMap } from "./HomesMap";

type Ask = Pick<HomeSettings, "place" | "minBeds" | "minBaths" | "minRent" | "maxRent" | "radiusKm" | "moveIn" | "everyMinutes" | "paused"> & {
  middle: { lat: number; lon: number } | null; // null: friends don't get to know
};

const VIEWS = ["all", "new", "saved", "hidden"] as const;
type View = (typeof VIEWS)[number];
const SHOWS: Record<View, (h: HomeView) => boolean> = {
  all: h => h.mark !== "hidden",
  new: h => h.mark !== "hidden" && h.isNew,
  saved: h => h.mark === "saved",
  hidden: h => h.mark === "hidden",
};

const SORTS = {
  "best photos": (a, b) => (b.photoScore ?? -1) - (a.photoScore ?? -1),
  newest: (a, b) => b.firstSeen.localeCompare(a.firstSeen),
  cheapest: (a, b) => a.price - b.price,
  closest: (a, b) => (a.km ?? 0) - (b.km ?? 0),
} satisfies Record<string, (a: HomeView, b: HomeView) => number>;
type Sort = keyof typeof SORTS;

const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;
const Time = ({ iso, options }: { iso: string; options: Intl.DateTimeFormatOptions }) => (
  <LocalDate value={iso.slice(0, 19).replace("T", " ")} options={options} />
);
// a plain day, the same in every time zone
const dayName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function Homes({ state, owner }: { state: Omit<HomesState, "settings"> & { settings: Ask }; owner: boolean }) {
  const router = useRouter();
  const [view, setView] = useState<View>("all");
  const [sort, setSort] = useState<Sort>("best photos");
  const [picked, setPicked] = useState<number[]>([]);
  const map = useRef<HTMLDivElement>(null);
  const { homes, settings: s, checking } = state;

  // keep up by itself: often while a check is running, every minute otherwise
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), checking ? 5000 : 60_000);
    return () => clearInterval(timer);
  }, [checking, router]);

  const shown = homes.filter(SHOWS[view]).sort(SORTS[sort]);

  const cardOf = (id: number) => document.getElementById(`home-${id}`);
  function showOnMap(h: HomeView) {
    setPicked([h.id]);
    map.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function check() {
    await attempt("couldn't start a check", () => api("/api/homes/check", { method: "POST" }));
    router.refresh();
  }
  async function mark(h: HomeView, to: HomeView["mark"]) {
    await attempt("couldn't save that", () => api("/api/homes/listings", { method: "PATCH", body: { ids: h.ids, mark: to } }));
    router.refresh();
  }

  return (
    <>
      <TopBar title="homes">
        {owner && (
          <>
            <button type="button" className="btn" disabled={checking} onClick={check}>
              {checking ? "checking…" : "check now"}
            </button>
            <a className="btn" href="/homes/settings">
              settings
            </a>
          </>
        )}
      </TopBar>
      <main>
        <p className="meta hm-ask">
          {s.minBeds}+ bed, {s.minBaths}+ bath, {s.minRent ? `${dollars(s.minRent)} to` : "up to"} {dollars(s.maxRent)}, within {s.radiusKm} km of {s.place}
          {s.moveIn && <>, free by {dayName(s.moveIn)}</>}
        </p>
        <p className="hint">
          {s.paused ? "checks are paused" : `checks every ${s.everyMinutes} minutes`}
          {state.checkedAt && (
            <>
              , last at <Time iso={state.checkedAt} options={{ timeStyle: "short" }} />
            </>
          )}
          {state.waiting > 0 && `, ${state.waiting} still to look at`}
          {owner && !state.rating && ", photos aren't rated without ANTHROPIC_API_KEY"}
        </p>
        {state.trouble.map(t => (
          <p key={t.source} className="hint hm-trouble">
            {t.source} {t.error}
            {t.waitUntil && (
              <>
                , trying again after <Time iso={t.waitUntil} options={{ timeStyle: "short" }} />
              </>
            )}
          </p>
        ))}

        <div className="hm-controls">
          <Tabs
            label="which homes"
            options={owner ? VIEWS : VIEWS.filter(v => v !== "hidden")}
            value={view}
            onPick={setView}
            show={v => (
              <>
                {v} <span className="cnt">{homes.filter(SHOWS[v]).length}</span>
              </>
            )}
          />
          <label className="form hm-sort">
            <span className="hint">sort</span>
            <select value={sort} onChange={e => setSort(e.target.value as Sort)}>
              {Object.keys(SORTS).filter(k => k !== "closest" || s.middle).map(k => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
        </div>

        {shown.length > 0 && (
          <div className="hm-where" ref={map}>
            <HomesMap homes={shown} middle={s.middle} radiusKm={s.radiusKm} picked={picked} onPick={setPicked} />
            {shown
              .filter(h => picked.includes(h.id))
              .map(h => (
                <button key={h.id} type="button" className="hm-picked" onClick={() => cardOf(h.id)?.scrollIntoView({ behavior: "smooth", block: "center" })}>
                  <img src={h.photos[0]} alt="" referrerPolicy="no-referrer" />
                  <span>
                    <b>{dollars(h.price)}</b> {h.hood}
                    <span className="meta">
                      {h.beds} bed, {h.baths ?? "?"} bath{h.address && `, ${h.address}`}
                    </span>
                  </span>
                  <span className="hint">see it</span>
                </button>
              ))}
          </div>
        )}

        {shown.length ? (
          <ul className="hm-list">
            {shown.map(h => (
              <Home key={h.id} home={h} place={s.place} onMap={() => showOnMap(h)} onMark={owner ? to => mark(h, to) : null} />
            ))}
          </ul>
        ) : (
          <p className="note">{view !== "all" ? "nothing here" : checking || !state.checkedAt ? "nothing yet, still looking" : "nothing fits right now"}</p>
        )}
      </main>
    </>
  );
}

const googleMap = (h: HomeView) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(h.rough && h.address ? `${h.address}, Vancouver BC` : `${h.lat},${h.lon}`)}`;

function Home({
  home: h,
  place,
  onMap,
  onMark,
}: {
  home: HomeView;
  place: string;
  onMap: () => void;
  onMark: ((to: HomeView["mark"]) => void) | null;
}) {
  const facts = [
    h.beds !== null && `${h.beds} bed`,
    h.baths !== null && `${h.baths} bath`,
    h.sqft !== null && h.sqft > 0 && `${h.sqft.toLocaleString("en-US")} sq ft`,
  ].filter(Boolean);
  return (
    <li className="hm-home" id={`home-${h.id}`}>
      <div className="hm-photos" tabIndex={0} role="group" aria-label={`photos of ${h.title}`}>
        {h.photos.slice(0, 12).map((src, i) => (
          <img key={src} src={src} alt={`photo ${i + 1}`} loading="lazy" referrerPolicy="no-referrer" />
        ))}
      </div>
      <div className="hm-line">
        <span className="amount">{dollars(h.price)}</span>
        <span className="tag">
          {h.gone ? "no longer listed" : h.isNew ? "new" : ""}
        </span>
        <span className="hm-score" title="Claude's score for the photos">
          {h.photoScore === null ? "photos not rated" : `photos ${h.photoScore}/10`}
        </span>
      </div>
      <p className="hm-hood">
        <b>{h.hood}</b>
        {h.km !== null && (h.km < 0.3 ? `, right by ${place}` : `, ${h.km.toFixed(1)} km ${h.way} of ${place}`)}
      </p>
      <p className="meta">
        {h.address && `${h.address} · `}
        <button type="button" className="textlink" onClick={onMap}>
          on the map
        </button>
        {" · "}
        <Out className="textlink" href={googleMap(h)}>
          google maps
        </Out>
        {h.rough && " · rough spot"}
      </p>
      <Out className="hm-title" href={h.links[0].url}>
        {h.title}
      </Out>
      <p className="meta">{facts.join(" · ")}</p>
      <p className="meta">
        {h.availableOn ? `free ${dayName(h.availableOn)}` : "doesn't say when it's free"}
      </p>
      {h.features.length > 0 && <p className="hint">{h.features.map(f => FEATURE_NAMES[f]).join(", ")}</p>}
      {h.photoNote && <p className="hint">{h.photoNote}</p>}
      <div className="hm-actions">
        {h.links.map((l, i) => (
          <Out key={l.url} className="textlink" href={l.url}>
            {l.source}
            {h.links.filter(o => o.source === l.source).length > 1 && ` ${h.links.slice(0, i + 1).filter(o => o.source === l.source).length}`}
          </Out>
        ))}
        {onMark ? (
          <span className="hm-marks">
            <button type="button" className="chip" aria-pressed={h.mark === "saved"} onClick={() => onMark(h.mark === "saved" ? null : "saved")}>
              {h.mark === "saved" ? "saved" : "save"}
            </button>
            <button type="button" className="chip" aria-pressed={h.mark === "hidden"} onClick={() => onMark(h.mark === "hidden" ? null : "hidden")}>
              {h.mark === "hidden" ? "hidden" : "hide"}
            </button>
          </span>
        ) : (
          h.mark === "saved" && <span className="hm-marks meta">saved</span>
        )}
      </div>
    </li>
  );
}
