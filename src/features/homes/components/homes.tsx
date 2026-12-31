"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { attempt, flash } from "@/components/flash";
import { Chip } from "@/components/chips";
import { useShare } from "@/components/friend-link";
import { LocalDate } from "@/components/local-date";
import { Tabs } from "@/components/tabs";
import { TopBar } from "@/components/top-bar";
import { FEATURES, type Feature, type HomeSettings } from "@/features/homes/lib/types";
import { byFree, filtered, freeWhen, homesIn, matching, NO_FILTERS, readView, sameFilters, SORTS, TABS, viewQuery, type Kept, type Search, type View } from "@/features/homes/lib/view";
import { api } from "@/lib/api";
import { PHONE, usePopover } from "@/lib/hooks";
import { flip } from "@/lib/lists";
import { cx, plural } from "@/lib/text";
import { store, stored } from "@/lib/storage";
import type { HomesState, HomeView } from "@/features/homes/server/homes";
import { Afloat, SortBy } from "./afloat";
import { Stage } from "./contact";
import { Facts, MoveIn, RentGap } from "./facts";
import { HomeDetail } from "./home-detail";
import { HomesMap } from "./homes-map";
import { KeptSearches } from "./kept";
import { Shore } from "./shore";
import { dollars, freeOn, rentOf, rooms } from "@/features/homes/lib/say";

type Ask = Pick<HomeSettings, "bestBy" | "picks" | "place" | "minBeds" | "minBaths" | "minRent" | "maxRent" | "radiusKm" | "moveIn" | "paused" | "lat" | "lon">;

export type Change = Partial<Pick<HomeView, "mark" | "been">>;

// what a search is made of, besides its filters
const SEARCHED = { place: 1, radiusKm: 1, minRent: 1, maxRent: 1, minBeds: 1, minBaths: 1, moveIn: 1 } satisfies Record<keyof Search, 1>;

const LAST = "homes:view"; // the last search, tab and sort, on this device

const Time = ({ iso }: { iso: string }) => <LocalDate value={iso.slice(0, 19).replace("T", " ")} options={{ timeStyle: "short" }} />;

export function Homes({ state, today, owner, places }: { state: Omit<HomesState, "settings" | "usual"> & { settings: Ask; usual: Ask }; today: string; owner: boolean; places: string[] }) {
  const router = useRouter();
  const share = useShare();
  const view = readView(useSearchParams());
  const [picked, setPicked] = useState<number[]>([]); // on the map
  const [hot, setHot] = useState<number | null>(null); // the card under the pointer
  const body = useRef<HTMLDivElement>(null);
  const openedHere = useRef(false); // so closing a home can go back to the list
  const listY = useRef(0); // where the list was before a phone showed the map
  const [loading, load] = useTransition();
  const { homes, settings: s, usual, kept, checking, looking } = state;
  // the search this is a version of: a kept one, or my usual
  const at = kept.find(k => k.id === view.kept) ?? null;
  const base: Ask = { ...usual, ...at?.search };
  const baseFilters = at?.filters ?? NO_FILTERS;
  // what was just picked shows right away, while the server looks
  const [asked, setAsked] = useOptimistic<Ask>(s);
  const heading = useRef<View | null>(null); // the view being loaded, so quick changes add up
  useEffect(() => {
    if (!loading) heading.current = null;
  }, [loading]);
  const latest = () => heading.current ?? readView(new URLSearchParams(window.location.search));

  // keep up by itself: often while a check is running, every minute otherwise
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), checking || looking ? 5000 : 60_000);
    return () => clearInterval(timer);
  }, [checking, looking, router]);

  // coming back to the plain address picks up the last search, tab and sort
  useEffect(() => {
    if (window.location.search) return;
    const last = readView(new URLSearchParams(stored(LAST) ?? ""));
    const from = kept.find(k => k.id === last.kept);
    const query = viewQuery({ ...readView(new URLSearchParams()), ...(from ? settingsOf(from) : { search: last.search }), tab: last.tab, sort: last.sort });
    if (query) router.replace(query, { scroll: false });
    // only on the way in
  }, [router]);

  // where the tabs sit before they stick
  const listTop = () => body.current!.getBoundingClientRect().top + window.scrollY;

  function go(part: Partial<View>, how: "push" | "replace" = "replace") {
    const next = { ...latest(), ...part };
    if (part.map && !view.map) listY.current = window.scrollY;
    if (heading.current) return startOver(next, how);
    if (part.tab || part.sort || part.kept) store(LAST, viewQuery(next));
    window.history[how === "push" ? "pushState" : "replaceState"](null, "", viewQuery(next) || window.location.pathname);
  }
  // what's the same as usual stays out of the address
  const unusual = (search: Search) => Object.fromEntries(Object.entries(search).filter(([k, v]) => v !== usual[k as keyof Search])) as Search;
  const settingsOf = (k: Kept | null) => ({ kept: k?.id ?? null, search: unusual(k?.search ?? {}), ...(k?.filters ?? NO_FILTERS) });
  // the search is the server's to answer
  function ask(part: Search, how?: "replace") {
    const now = { ...latest(), home: null };
    startOver({ ...now, search: unusual({ ...now.search, ...part }) }, how);
  }
  function startOver(next: View, how: "push" | "replace" = "push") {
    store(LAST, viewQuery({ ...next, ...NO_FILTERS, map: false }));
    setPicked([]);
    heading.current = next;
    load(() => {
      setAsked({ ...usual, ...next.search });
      router[how](viewQuery(next) || window.location.pathname, { scroll: false });
    });
  }
  const pick = (k: Kept | null, how?: "push" | "replace") => startOver({ ...latest(), ...settingsOf(k), home: null }, how);

  // the searches I keep
  const asQuery = () => viewQuery({ ...latest(), kept: null }) || "?";
  async function keep(name: string, query = asQuery()) {
    const { id } = await api<{ id: number }>("/api/homes/searches", { method: "POST", body: { name, query } });
    go({ kept: id });
    router.refresh();
  }
  async function rename(name: string) {
    await api(`/api/homes/searches/${at!.id}`, { method: "PATCH", body: { name } });
    router.refresh();
  }
  async function update() {
    const { id, name } = at!;
    const done = await attempt("couldn't save that", () => api(`/api/homes/searches/${id}`, { method: "PATCH", body: { query: asQuery() } }));
    if (done) flash(`updated ${name}`);
    router.refresh();
  }
  async function remove() {
    const { id, name, search, filters } = at!;
    const done = await attempt("couldn't remove that", () => api(`/api/homes/searches/${id}`, { method: "DELETE" }));
    if (!done) return;
    const query = viewQuery({ ...readView(new URLSearchParams()), search, ...filters });
    pick(null, "replace");
    flash(`removed ${name}`, {
      ms: 8000,
      action: {
        label: "undo",
        run: () =>
          void attempt("couldn't bring it back", async () => {
            const back = await api<{ id: number }>("/api/homes/searches", { method: "POST", body: { name, query } });
            pick({ id: back.id, name, search, filters }, "replace");
          }),
      },
    });
  }

  // a different list starts from its top
  function change(part: Partial<View>, how?: "push" | "replace") {
    go(part, how);
    setPicked([]);
    const top = listTop();
    if (window.scrollY > top) window.scrollTo(0, top);
  }

  // phones swap the list for the map, then come back to the same spot in it
  const wasMap = useRef(view.map);
  useLayoutEffect(() => {
    if (wasMap.current === view.map) return;
    wasMap.current = view.map;
    if (!window.matchMedia(PHONE).matches) return;
    window.scrollTo(0, view.map ? listTop() : listY.current);
  }, [view.map]);

  const now = { today, picks: s.picks };
  const shown = homesIn(homes, view, now);
  const open = homes.find(h => view.home !== null && h.ids.includes(view.home)) // any posting of it, so shared links last;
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
  async function mark(h: HomeView, to: Change) {
    const done = await attempt("couldn't save that", async () => {
      await api("/api/homes/listings", { method: "PATCH", body: { ids: h.ids, ...to } });
      return true;
    });
    if (done && to.mark === "hidden") flash(`hid the ${dollars(h.price)} one in ${h.hood}`, { ms: 8000, action: { label: "undo", run: () => void mark(h, { mark: h.mark }) } });
    router.refresh();
  }

  // only choices that leave something out
  const inTab = matching(homes, { ...view, ...NO_FILTERS }, today);
  const areas = [...new Set(inTab.map(h => h.hood))].sort();
  const has = FEATURES.filter(f => view.has.includes(f) || inTab.some(h => h.features.includes(f)));
  const flipHas = (f: Feature) => change({ has: FEATURES.filter(x => flip(view.has, f).includes(x)) });
  // each move-in choice says how many homes the other filters leave it
  const counts = new Map<string, number>();
  for (const home of matching(homes, { ...view, free: [] }, today)) {
    const when = freeWhen(home, today);
    counts.set(when, (counts.get(when) ?? 0) + 1);
  }
  const frees = [...new Set([...inTab.map(h => freeWhen(h, today)), ...view.free])].sort(byFree);
  const withPicked = <T,>(list: T[], v: T | null) => (v === null || list.includes(v) ? list : [...list, v]);

  // a best pick keeps its number however the list is sorted
  const ranks = new Map(view.tab === "best" ? homesIn(homes, { ...view, sort: SORTS[0] }, now).map((h, i) => [h.id, i + 1]) : []);
  const spot = open ? shown.findIndex(h => h.id === open.id) : -1;
  const card = (h: HomeView) => (
    <Card key={h.id} home={h} today={today} moveIn={s.moveIn} rank={ranks.get(h.id) ?? null} lit={picked.includes(h.id)} onOpen={() => openHome(h.id)} onHover={on => setHot(on ? h.id : null)} owner={owner} onMark={to => mark(h, to)} has={view.has} onHas={flipHas} />
  );

  const status = (
    <p className="hint hm-status">
      {s.paused ? "checks are paused" : checking ? "checking now" : state.checkedAt ? <>checked <Time iso={state.checkedAt} /></> : "not checked yet"}
      {looking && ", looking for more"}
      {owner && !checking && (
        <>
          {" · "}
          <button type="button" className="textlink hm-check" onClick={check}>
            check now
          </button>
        </>
      )}
      {state.trouble.length > 0 && <Trouble of={state.trouble} />}
    </p>
  );
  const changed = !sameFilters(view, baseFilters) || (Object.keys(asked) as (keyof Ask)[]).some(k => k in SEARCHED && asked[k] !== base[k]);

  return (
    <>
      <TopBar title="homes">
        {status}
        {owner && (
          <a className="btn hm-settings" href="/homes/settings">
            settings
          </a>
        )}
      </TopBar>
      <main>
        <div className="hm-top">
          {(owner || kept.length > 0) && <KeptSearches kept={kept} at={at} changed={changed} owner={owner} onPick={k => pick(k)} onKeep={name => keep(name)} onUpdate={update} onRename={rename} onRemove={remove} />}
          <Afloat asked={asked} usual={base} filters={baseFilters} view={view} places={[usual.place, ...places]} areas={withPicked(areas, view.area)} has={has} frees={frees} counts={counts} onAsk={part => ask(part, "replace")} onChange={change} />
          <Shore homes={shown} min={asked.minRent} max={asked.maxRent} hot={hot} onPick={(minRent, maxRent) => ask({ minRent, maxRent }, "replace")} onOpen={openHome} onHover={setHot} />
        </div>
        <div className="hm-body" ref={body} data-map={view.map || undefined} aria-busy={loading}>
          <div className="hm-bar">
            <div className="hm-tabs">
              <Tabs
                label="which homes"
                options={TABS.filter(t => (t !== "hidden" || owner) && (t !== "sheet" || state.sheet))}
                value={view.tab}
                onPick={tab => tab !== view.tab && change({ tab }, "push")}
                show={t => (
                  <>
                    {t} <span className="cnt">{homesIn(homes, view, now, t).length}</span>
                  </>
                )}
              />
              {changed && (
                <span className="hm-mine">
                  <button type="button" className="textlink" onClick={() => pick(at, "replace")}>
                    start over
                  </button>
                </span>
              )}
              <SortBy value={view.sort} onPick={sort => change({ sort })} />
              <button type="button" className="chip hm-switch" onClick={() => (setPicked([]), go({ map: !view.map }, "push"))}>
                {view.map ? "list" : "map"}
              </button>
            </div>
          </div>

          <div className="hm-results">
            {shown.length ? (
              <ul className="hm-list">{shown.map(card)}</ul>
            ) : (
              <p className="note">
                {filtered(view) ? "no matches" : view.tab === "been" ? "nowhere yet" : view.tab === "saved" || view.tab === "hidden" ? `nothing ${view.tab} yet` : checking || !state.checkedAt ? "still looking" : "no matches"}
              </p>
            )}
            <div className="hm-foot">
              {(owner ? (["been", "hidden"] as const) : (["been"] as const)).map(t => (
                <button key={t} type="button" className="textlink hm-check" onClick={() => change({ tab: t }, "push")}>
                  {t === "been" ? "been there" : t} {homesIn(homes, view, now, t).length}
                </button>
              ))}
              {owner && (
                <a className="textlink hm-check" href="/homes/settings">
                  settings
                </a>
              )}
              {status}
            </div>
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
          moveIn={s.moveIn}
          today={today}
          spot={spot < 0 ? null : `${spot + 1} of ${shown.length}`}
          onStep={spot < 0 ? null : by => shown[spot + by] && go({ home: shown[spot + by].id })}
          hasPrev={spot > 0}
          hasNext={spot >= 0 && spot < shown.length - 1}
          onClose={closeHome}
          onMap={() => showOnMap(open)}
          sheet={state.sheet}
          owner={owner}
          onMark={to => (to.mark === "hidden" && closeHome(), mark(open, to))}
          onShare={() => share(`/homes${viewQuery({ ...readView(new URLSearchParams()), search: view.search, home: open.id })}`)}
        />
      )}
    </>
  );
}

// The whole card opens the home. Its marks sit on top of that.
function Card({
  home: h,
  today,
  moveIn,
  rank,
  lit,
  onOpen,
  onHover,
  owner,
  onMark,
  has,
  onHas,
}: {
  home: HomeView;
  today: string;
  moveIn: string | null;
  rank: number | null; // among the best
  lit: boolean;
  onOpen: () => void;
  onHover: (on: boolean) => void;
  owner: boolean;
  onMark: (to: Change) => void;
  has: Feature[]; // the extras it's filtered by
  onHas: (f: Feature) => void;
}) {
  return (
    <li className={cx("hm-home", lit && "lit")} onPointerEnter={e => e.pointerType === "mouse" && onHover(true)} onPointerLeave={() => onHover(false)}>
      <div className="hm-thumb">
        {h.photos.length ? <img src={h.photos[0]} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <NoPhoto />}
        {rank && <b className="hm-plate" aria-label={`best pick number ${rank}`}>{rank}</b>}
        {h.been && <b className="hm-been">been there</b>}
        {h.photos.length > 0 && <span>{plural(h.photos.length, "photo")}</span>}
      </div>
      <div className="hm-text">
        <p className="hm-price">
          <a
            href={`?home=${h.id}`}
            aria-label={`${rentOf(h)}, ${rooms(h)}, ${h.hood}`}
            onClick={e => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab
              e.preventDefault();
              onOpen();
            }}
          >
            {rentOf(h)}
          </a>
          <RentGap home={h} />
          {(h.gone || h.isNew) && <span className={cx("tag", h.gone && "gone")}>{h.gone ? "no longer listed" : "new"}</span>}
        </p>
        <p className="hm-rooms">{rooms({ ...h, sqft: null })}</p>
        <p>{(h.sheet && h.address) || h.hood}</p>
        <Stage home={h} moveIn={moveIn} today={today} />
        <p className="hm-free">{freeOn(h, today)}</p>
        <Facts home={h} has={has} onHas={onHas} />
        <Marks home={h} owner={owner} onMark={onMark} />
      </div>
      <MoveIn home={h} today={today} />
    </li>
  );
}

// Which sites it couldn't look at, and why.
function Trouble({ of }: { of: HomesState["trouble"] }) {
  const pop = usePopover();
  return (
    <>
      {" · "}
      <button type="button" className="textlink hm-check hm-trouble" {...pop.button}>
        without {of.map(t => t.source).join(", ")}
      </button>
      <span {...pop.panel} className="pop hm-why">
        {of.map(t => (
          <span key={t.source}>
            {t.source} {t.error}
            {t.waitUntil && <>, trying again after <Time iso={t.waitUntil} /></>}
          </span>
        ))}
      </span>
    </>
  );
}

// A house on the water, for a home from the sheet with no photos.
const NoPhoto = () => (
  <svg className="hm-nophoto" viewBox="0 0 120 90" aria-hidden="true">
    <path d="M38 62V38l22-17 22 17v24M54 62V48h12v14M72 29v-9h6v14" />
    <path d="M18 68q7-6 14 0t14 0 14 0 14 0 14 0 14 0M32 77q7-6 14 0t14 0 14 0 14 0" />
  </svg>
);

// Friends can say they've been there. Saving and hiding are mine.
export function Marks({ home: h, owner, onMark }: { home: HomeView; owner: boolean; onMark: (to: Change) => void }) {
  const been = (
    <Chip on={h.been} onClick={() => onMark({ been: !h.been })}>
      been there
    </Chip>
  );
  if (!owner)
    return (
      <div className="hm-marks">
        {been}
        {h.mark === "saved" && <span className="meta">saved</span>}
      </div>
    );
  return (
    <div className="hm-marks mine">
      <Chip on={h.mark === "saved"} onClick={() => onMark({ mark: h.mark === "saved" ? null : "saved" })}>
        {h.mark === "saved" ? "saved" : "save"}
      </Chip>
      {been}
      <Chip on={h.mark === "hidden"} onClick={() => onMark({ mark: h.mark === "hidden" ? null : "hidden" })}>
        {h.mark === "hidden" ? "unhide" : "hide"}
      </Chip>
    </div>
  );
}
