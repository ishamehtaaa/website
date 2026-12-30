"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { attempt, flash } from "@/components/Flash";
import { LocalDate } from "@/components/LocalDate";
import { Tabs } from "@/components/Tabs";
import { TopBar } from "@/components/TopBar";
import type { HomeSettings } from "@/homes/types";
import { filtered, homesIn, readView, SORTS, TABS, viewQuery, type Sort, type View } from "@/homes/view";
import { api } from "@/lib/api";
import { cx, plural } from "@/lib/text";
import type { HomesState, HomeView } from "@/server/homes";
import { HomeDetail } from "./HomeDetail";
import { HomesMap } from "./HomesMap";
import { dayName, dollars, freeOn, rooms } from "./say";

type Ask = Pick<HomeSettings, "place" | "minBeds" | "minBaths" | "minRent" | "maxRent" | "radiusKm" | "moveIn" | "paused" | "lat" | "lon">;

const LAST = "homes:view"; // the last tab and sort, on this device
const PHONE = "(max-width: 640px)";

const Time = ({ iso }: { iso: string }) => <LocalDate value={iso.slice(0, 19).replace("T", " ")} options={{ timeStyle: "short" }} />;

export function Homes({ state, owner }: { state: Omit<HomesState, "settings"> & { settings: Ask }; owner: boolean }) {
  const router = useRouter();
  const view = readView(useSearchParams());
  const [picked, setPicked] = useState<number[]>([]); // on the map
  const [hot, setHot] = useState<number | null>(null); // the card under the pointer
  const body = useRef<HTMLDivElement>(null);
  const openedHere = useRef(false); // so closing a home can go back to the list
  const listY = useRef(0); // where the list was before a phone showed the map
  const { homes, settings: s, checking } = state;

  // keep up by itself: often while a check is running, every minute otherwise
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), checking ? 5000 : 60_000);
    return () => clearInterval(timer);
  }, [checking, router]);

  // coming back to the plain address picks up the last tab and sort
  useEffect(() => {
    if (window.location.search) return;
    const last = readView(new URLSearchParams(localStorage.getItem(LAST) ?? ""));
    const query = viewQuery({ ...readView(new URLSearchParams()), tab: last.tab, sort: last.sort });
    if (query) router.replace(query, { scroll: false });
  }, [router]);

  function go(part: Partial<View>, how: "push" | "replace" = "replace") {
    const next = { ...readView(new URLSearchParams(window.location.search)), ...part };
    if (part.map && !view.map) listY.current = window.scrollY;
    if (part.tab || part.sort) localStorage.setItem(LAST, viewQuery(next));
    window.history[how === "push" ? "pushState" : "replaceState"](null, "", viewQuery(next) || window.location.pathname);
  }
  // a different list starts from its top
  function change(part: Partial<View>, how?: "push" | "replace") {
    go(part, how);
    setPicked([]);
    const top = body.current!.getBoundingClientRect().top + window.scrollY;
    if (window.scrollY > top) window.scrollTo(0, top);
  }

  // phones swap the list for the map, then come back to the same spot in it
  const wasMap = useRef(view.map);
  useLayoutEffect(() => {
    if (wasMap.current === view.map) return;
    wasMap.current = view.map;
    if (!window.matchMedia(PHONE).matches) return;
    window.scrollTo(0, view.map ? body.current!.getBoundingClientRect().top + window.scrollY : listY.current);
  }, [view.map]);

  const shown = homesIn(homes, view);
  const open = homes.find(h => h.id === view.home);
  useEffect(() => {
    if (!open) openedHere.current = false;
  }, [open]);

  function openHome(id: number) {
    openedHere.current = true;
    go({ home: id }, "push");
  }
  function closeHome() {
    if (openedHere.current) window.history.back();
    else go({ home: null });
  }
  function showOnMap(h: HomeView) {
    openedHere.current = false;
    setPicked([h.id]);
    go({ home: null, map: true });
  }

  async function check() {
    await attempt("couldn't start a check", () => api("/api/homes/check", { method: "POST" }));
    router.refresh();
  }
  async function mark(h: HomeView, to: HomeView["mark"]) {
    const done = await attempt("couldn't save that", async () => {
      await api("/api/homes/listings", { method: "PATCH", body: { ids: h.ids, mark: to } });
      return true;
    });
    if (done && to === "hidden") flash(`hid the ${dollars(h.price)} one in ${h.hood}`, { ms: 8000, action: { label: "undo", run: () => void mark(h, h.mark) } });
    router.refresh();
  }

  // only choices that leave something out
  const inTab = homesIn(homes, { ...view, rent: null, beds: null, area: null, fresh: false });
  const prices = inTab.map(h => h.price);
  const rents = Array.from({ length: 40 }, (_, i) => (i + 1) * 500).filter(r => r >= Math.min(...prices) && r < Math.max(...prices));
  const beds = [...new Set(inTab.map(h => h.beds ?? 0))].sort((a, b) => a - b).slice(1);
  const areas = [...new Set(inTab.map(h => h.hood))].sort();
  const withPicked = <T,>(list: T[], v: T | null) => (v === null || list.includes(v) ? list : [...list, v]);

  const at = open ? shown.findIndex(h => h.id === open.id) : -1;
  const card = (h: HomeView) => (
    <Card key={h.id} home={h} place={s.place} lit={picked.includes(h.id)} onOpen={() => openHome(h.id)} onHover={on => setHot(on ? h.id : null)} onMark={owner ? to => mark(h, to) : null} />
  );

  return (
    <>
      <TopBar title="homes">
        {owner && (
          <a className="btn" href="/homes/settings">
            settings
          </a>
        )}
      </TopBar>
      <main>
        <p className="meta hm-ask">
          {s.minBeds}+ bed, {s.minBaths}+ bath, {s.minRent ? `${dollars(s.minRent)} to` : "up to"} {dollars(s.maxRent)}, within {s.radiusKm} km of {s.place}
          {s.moveIn && <>, free by {dayName(s.moveIn)}</>}
        </p>
        <p className="hint">
          {s.paused ? "checks are paused" : checking ? "checking now" : state.checkedAt ? <>checked <Time iso={state.checkedAt} /></> : "not checked yet"}
          {state.waiting > 0 && `, ${state.waiting} still to look at`}
          {owner && !checking && (
            <>
              {" · "}
              <button type="button" className="textlink hm-check" onClick={check}>
                check now
              </button>
            </>
          )}
        </p>
        {state.trouble.map(t => (
          <p key={t.source} className="hint hm-trouble">
            {t.source} {t.error}
            {t.waitUntil && <>, trying again after <Time iso={t.waitUntil} /></>}
          </p>
        ))}

        <div className="hm-body" ref={body} data-map={view.map || undefined}>
          <div className="hm-bar">
            <div className="hm-tabs">
              <Tabs
                label="which homes"
                options={owner ? TABS : TABS.filter(t => t !== "hidden")}
                value={view.tab}
                onPick={tab => tab !== view.tab && change({ tab }, "push")}
                show={t => (
                  <>
                    {t} <span className="cnt">{homesIn(homes, view, t).length}</span>
                  </>
                )}
              />
              <button type="button" className="chip hm-switch" onClick={() => (setPicked([]), go({ map: !view.map }, "push"))}>
                {view.map ? "list" : "map"}
              </button>
            </div>
            <div className="hm-filters" role="group" aria-label="sort and filter">
              <Choice label="sort" value={view.sort} on={view.sort !== SORTS[0]} onPick={v => change({ sort: v as Sort })} options={SORTS.map(o => [o, o])} />
              <Choice label="rent" value={view.rent} onPick={v => change({ rent: Number(v) || null })} options={[["", "any rent"], ...withPicked(rents, view.rent).map(r => [r, `up to ${dollars(r)}`] as const)]} />
              <Choice label="bedrooms" value={view.beds} onPick={v => change({ beds: Number(v) || null })} options={[["", "any beds"], ...withPicked(beds, view.beds).map(b => [b, `${b}+ beds`] as const)]} />
              <Choice label="area" value={view.area} onPick={v => change({ area: v || null })} options={[["", "any area"], ...withPicked(areas, view.area).map(a => [a, a] as const)]} />
              <button type="button" className="chip" aria-pressed={view.fresh} onClick={() => change({ fresh: !view.fresh })}>
                new today
              </button>
              {filtered(view) && (
                <button type="button" className="textlink hm-clear" onClick={() => change({ rent: null, beds: null, area: null, fresh: false })}>
                  clear
                </button>
              )}
            </div>
          </div>

          <div className="hm-results">
            {shown.length ? (
              <ul className="hm-list">{shown.map(card)}</ul>
            ) : (
              <p className="note">
                {filtered(view) ? "nothing here matches those filters" : view.tab === "saved" || view.tab === "hidden" ? `nothing ${view.tab} yet` : checking || !state.checkedAt ? "nothing yet, still looking" : "nothing fits right now"}
              </p>
            )}
          </div>

          <div className="hm-where">
            <HomesMap homes={shown} middle={s} radiusKm={s.radiusKm} picked={picked} hot={hot} onPick={setPicked} />
            {picked.length > 0 && (
              <div className="hm-picked">
                <div className="hm-picked-head">
                  <span className="hint">{plural(picked.length, "home")} here</span>
                  <button type="button" className="chip" onClick={() => setPicked([])}>
                    close
                  </button>
                </div>
                <ul className="hm-list">{shown.filter(h => picked.includes(h.id)).map(card)}</ul>
              </div>
            )}
          </div>
        </div>
      </main>

      {open && (
        <HomeDetail
          home={open}
          place={s.place}
          spot={at < 0 ? null : `${at + 1} of ${shown.length}`}
          onStep={at < 0 ? null : by => shown[at + by] && go({ home: shown[at + by].id })}
          hasPrev={at > 0}
          hasNext={at >= 0 && at < shown.length - 1}
          onClose={closeHome}
          onMap={() => showOnMap(open)}
          onMark={owner ? to => (to === "hidden" && closeHome(), mark(open, to)) : null}
        />
      )}
    </>
  );
}

// a filter: a select that looks like a chip, filled in while it's doing something
function Choice({
  label,
  value,
  options,
  on = value !== null,
  onPick,
}: {
  label: string;
  value: string | number | null;
  options: readonly (readonly [string | number, string])[];
  on?: boolean;
  onPick: (value: string) => void;
}) {
  return (
    <select className={cx("hm-choice", on && "on")} aria-label={label} value={value ?? ""} onChange={e => onPick(e.target.value)}>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

// The whole card opens the home. Save and hide sit on top of that.
function Card({
  home: h,
  place,
  lit,
  onOpen,
  onHover,
  onMark,
}: {
  home: HomeView;
  place: string;
  lit: boolean;
  onOpen: () => void;
  onHover: (on: boolean) => void;
  onMark: ((to: HomeView["mark"]) => void) | null;
}) {
  return (
    <li className={cx("hm-home", lit && "lit")} onPointerEnter={e => e.pointerType === "mouse" && onHover(true)} onPointerLeave={() => onHover(false)}>
      <div className="hm-thumb">
        <img src={h.photos[0]} alt="" loading="lazy" referrerPolicy="no-referrer" />
        <span>{plural(h.photos.length, "photo")}</span>
      </div>
      <div className="hm-text">
        <p className="hm-price">
          <a
            href={`?home=${h.id}`}
            aria-label={`${dollars(h.price)}, ${rooms(h)}, ${h.hood}`}
            onClick={e => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab
              e.preventDefault();
              onOpen();
            }}
          >
            {dollars(h.price)}
          </a>
          {(h.gone || h.isNew) && <span className="tag">{h.gone ? "no longer listed" : "new"}</span>}
        </p>
        <p className="hm-rooms">{rooms(h)}</p>
        <p title={`from ${place}`}>
          {h.hood}, {h.km.toFixed(1)} km
        </p>
        <p className="meta">{freeOn(h)}</p>
        {onMark ? <Marks home={h} onMark={onMark} /> : h.mark === "saved" && <p className="meta">saved</p>}
      </div>
    </li>
  );
}

export function Marks({ home: h, onMark }: { home: HomeView; onMark: (to: HomeView["mark"]) => void }) {
  return (
    <div className="hm-marks">
      <button type="button" className="chip" aria-pressed={h.mark === "saved"} onClick={() => onMark(h.mark === "saved" ? null : "saved")}>
        {h.mark === "saved" ? "saved" : "save"}
      </button>
      <button type="button" className="chip" aria-pressed={h.mark === "hidden"} onClick={() => onMark(h.mark === "hidden" ? null : "hidden")}>
        {h.mark === "hidden" ? "unhide" : "hide"}
      </button>
    </div>
  );
}
