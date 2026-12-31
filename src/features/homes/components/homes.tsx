"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { attempt, flash } from "@/components/flash";
import { Chip } from "@/components/chips";
import { DateInput } from "@/components/date-input";
import { useShare } from "@/components/friend-link";
import { LocalDate } from "@/components/local-date";
import { Tabs } from "@/components/tabs";
import { TopBar } from "@/components/top-bar";
import { FEATURE_NAMES, FEATURES, type Feature, type HomeSettings } from "@/features/homes/lib/types";
import { byFree, filtered, freeWhen, homesIn, matching, NO_FILTERS, readView, SORTS, TABS, viewQuery, type Search, type Sort, type View } from "@/features/homes/lib/view";
import { api } from "@/lib/api";
import { PHONE, usePopover } from "@/lib/hooks";
import { flip } from "@/lib/lists";
import { cx, plural } from "@/lib/text";
import { store, stored } from "@/lib/storage";
import type { HomesState, HomeView } from "@/features/homes/server/homes";
import { Stage } from "./contact";
import { Facts, Icon, MoveIn, RentGap } from "./facts";
import { FilterSheet, summary } from "./filter-sheet";
import { HomeDetail } from "./home-detail";
import { HomesMap } from "./homes-map";
import { dollars, freeName, freeOn, freeShort, rentOf, rooms } from "@/features/homes/lib/say";

type Ask = Pick<HomeSettings, "bestBy" | "picks" | "place" | "minBeds" | "minBaths" | "minRent" | "maxRent" | "radiusKm" | "moveIn" | "paused" | "lat" | "lon">;

export type Change = Partial<Pick<HomeView, "mark" | "been">>;

const LAST = "homes:view"; // the last search, tab and sort, on this device

const Time = ({ iso }: { iso: string }) => <LocalDate value={iso.slice(0, 19).replace("T", " ")} options={{ timeStyle: "short" }} />;

export function Homes({ state, today, owner, places }: { state: Omit<HomesState, "settings" | "usual"> & { settings: Ask; usual: Ask }; today: string; owner: boolean; places: string[] }) {
  const router = useRouter();
  const share = useShare();
  const sheet = usePopover(); // phones keep the search and filters in here
  const view = readView(useSearchParams());
  const [picked, setPicked] = useState<number[]>([]); // on the map
  const [hot, setHot] = useState<number | null>(null); // the card under the pointer
  const body = useRef<HTMLDivElement>(null);
  const openedHere = useRef(false); // so closing a home can go back to the list
  const listY = useRef(0); // where the list was before a phone showed the map
  const [loading, load] = useTransition();
  const { homes, settings: s, usual, checking, looking } = state;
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
    const query = viewQuery({ ...readView(new URLSearchParams()), search: last.search, tab: last.tab, sort: last.sort });
    if (query) router.replace(query, { scroll: false });
  }, [router]);

  // where the tabs sit before they stick
  const listTop = () => body.current!.getBoundingClientRect().top + window.scrollY;

  function go(part: Partial<View>, how: "push" | "replace" = "replace") {
    const next = { ...latest(), ...part };
    if (part.map && !view.map) listY.current = window.scrollY;
    if (heading.current) return startOver(next, how);
    if (part.tab || part.sort) store(LAST, viewQuery(next));
    window.history[how === "push" ? "pushState" : "replaceState"](null, "", viewQuery(next) || window.location.pathname);
  }
  // the search is the server's to answer. What's the same as usual stays out of the address
  function ask(part: Search, how?: "replace") {
    const now = { ...latest(), home: null };
    const search = Object.fromEntries(Object.entries({ ...now.search, ...part }).filter(([k, v]) => v !== usual[k as keyof Search])) as Search;
    startOver({ ...now, search }, how);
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
  const backToUsual = () => startOver({ ...view, search: {}, home: null });
  async function keepSearch() {
    const done = await attempt("couldn't save that", async () => {
      await api("/api/homes/settings", { method: "PUT", body: view.search });
      return true;
    });
    if (!done) return;
    flash("that's the usual search now");
    backToUsual();
    router.refresh();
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
  const flipFree = (f: string) => change({ free: flip(view.free, f).sort(byFree) });
  const withPicked = <T,>(list: T[], v: T | null) => (v === null || list.includes(v) ? list : [...list, v]);

  // a best pick keeps its number however the list is sorted
  const ranks = new Map(view.tab === "best" ? homesIn(homes, { ...view, sort: SORTS[0] }, now).map((h, i) => [h.id, i + 1]) : []);
  const at = open ? shown.findIndex(h => h.id === open.id) : -1;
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
    </p>
  );
  const trouble = state.trouble.length > 0 && (
    <details className="hm-trouble">
      <summary>{state.trouble.map(t => t.source).join(", ")} unavailable</summary>
      {state.trouble.map(t => (
        <p key={t.source} className="hint">
          {t.source} {t.error}
          {t.waitUntil && <>, trying again after <Time iso={t.waitUntil} /></>}
        </p>
      ))}
    </details>
  );
  const reset = () => startOver({ ...latest(), ...NO_FILTERS, search: {}, home: null }, "replace");
  const [what, where] = summary(asked, view);
  const filters = view.free.length + view.has.length + Number(view.area !== null) + Number(view.fresh) + Object.keys(view.search).length;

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
        <div {...sheet.panel} className="pop hm-sheet" role="dialog" aria-label="filters">
          <div className="hm-sheet-top">
            <h2 className="shead">filters</h2>
            {owner && Object.keys(view.search).length > 0 && (
              <button type="button" className="textlink hm-check" onClick={keepSearch}>
                always search for this
              </button>
            )}
            {filters > 0 && (
              <button type="button" className="textlink hm-check" onClick={reset}>
                reset
              </button>
            )}
          </div>
          <FilterSheet asked={asked} usual={usual} view={view} places={places} areas={withPicked(areas, view.area)} has={has} frees={frees} onAsk={part => ask(part, "replace")} onChange={change} />
          <div className="hm-sheet-end">
            <button type="button" className="btn primary" onClick={sheet.close}>
              {loading ? "looking…" : `show ${plural(shown.length, "home")}`}
            </button>
          </div>
        </div>
        <div className="hm-refine">
          <SearchLine ask={asked} usual={usual} places={places} onPick={ask} />
          {Object.keys(view.search).length > 0 && (
            <p className="hint hm-mine">
              <button type="button" className="textlink" onClick={backToUsual}>
                back to usual
              </button>
              {owner && (
                <button type="button" className="textlink" onClick={keepSearch}>
                  save as usual
                </button>
              )}
            </p>
          )}
          <div className="hm-narrow">
            <div className="hm-when" role="group" aria-label="move-in date">
              {frees.map(f => (
                <button key={f} type="button" className={cx("hm-page", f === "unsaid" && "unsaid")} aria-pressed={view.free.includes(f)} aria-label={`${freeName(f)}, ${plural(counts.get(f) ?? 0, "home")}`} onClick={() => flipFree(f)}>
                  <b>{freeShort(f)}</b>
                  <span className="hint">{counts.get(f) ?? 0}</span>
                </button>
              ))}
            </div>
            <div className="hm-when" role="group" aria-label="only homes with">
              {has.map(f => (
                <button key={f} type="button" className="hm-need" aria-pressed={view.has.includes(f)} title={FEATURE_NAMES[f]} onClick={() => flipHas(f)}>
                  <Icon of={f} />
                  {f}
                </button>
              ))}
              <button type="button" className="hm-need" aria-pressed={view.fresh} onClick={() => change({ fresh: !view.fresh })}>
                <Icon of="fresh" />
                new today
              </button>
            </div>
            {trouble}
          </div>
        </div>
        <div className="hm-body" ref={body} data-map={view.map || undefined} aria-busy={loading}>
          <div className="hm-bar">
            <div className="hm-find">
              <button type="button" className="hm-finder" {...sheet.button}>
                <span>
                  <b>{what}</b>
                  <span>{where}</span>
                </span>
                <span className="hm-finder-end">filters{filters > 0 && ` ${filters}`}</span>
              </button>
              <button type="button" className="chip hm-switch" onClick={() => (setPicked([]), go({ map: !view.map }, "push"))}>
                {view.map ? "list" : "map"}
              </button>
            </div>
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
            </div>
            <div className="hm-sort" role="group" aria-label="sort and area">
              <Word label="sort" value={view.sort} on={view.sort !== SORTS[0]} onPick={v => change({ sort: v as Sort })} options={SORTS.map(o => [o, o])} />
              <span className="hm-wide">
                <Word label="area" value={view.area ?? ""} on={view.area !== null} onPick={v => change({ area: v || null })} options={[["", "any area"], ...withPicked(areas, view.area).map(a => [a, a] as const)]} />
                {filtered(view) && (
                  <button type="button" className="textlink hm-clear" onClick={() => change(NO_FILTERS)}>
                    clear
                  </button>
                )}
              </span>
            </div>
          </div>

          <div className="hm-results">
            {shown.length ? (
              <ul className="hm-list">{shown.map(card)}</ul>
            ) : (
              <div className="note">
                <p>{filtered(view) ? "no matches" : view.tab === "been" ? "nowhere yet" : view.tab === "saved" || view.tab === "hidden" ? `nothing ${view.tab} yet` : checking || !state.checkedAt ? "still looking" : "no matches"}</p>
                {filters > 0 && (
                  <button type="button" className="textlink hm-clear" onClick={reset}>
                    reset the filters
                  </button>
                )}
              </div>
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
              {trouble}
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
          spot={at < 0 ? null : `${at + 1} of ${shown.length}`}
          onStep={at < 0 ? null : by => shown[at + by] && go({ home: shown[at + by].id })}
          hasPrev={at > 0}
          hasNext={at >= 0 && at < shown.length - 1}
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

// The search, said as a sentence. Each part that can change has a wave under it.
function SearchLine({ ask: s, usual, places, onPick }: { ask: Ask; usual: Ask; places: string[]; onPick: (part: Search) => void }) {
  const word = (label: string, key: "minBeds" | "minBaths" | "minRent" | "maxRent" | "radiusKm", steps: number[], show: (n: number) => string) => (
    <Word
      label={label}
      value={s[key]}
      on={s[key] !== usual[key]}
      onPick={v => onPick({ [key]: Number(v) })}
      options={[...new Set([...steps, s[key], usual[key]])].sort((a, b) => a - b).map(n => [n, show(n)] as const)}
    />
  );
  const rents = Array.from({ length: 21 }, (_, i) => i * 500);
  return (
    <div className="hm-ask" role="group" aria-label="search">
      {word("bedrooms, at least", "minBeds", [1, 2, 3, 4, 5], n => `${n}+ beds`)} and {word("bathrooms, at least", "minBaths", [1, 1.5, 2, 2.5, 3, 4], n => `${n}+ baths`)}, from{" "}
      {word("lowest rent", "minRent", rents.filter(r => r < s.maxRent), dollars)} to {word("highest rent", "maxRent", rents.filter(r => r > s.minRent), dollars)}, within{" "}
      {word("how far", "radiusKm", [1, 2, 3, 5, 8, 10, 15, 25], n => `${n} km`)} of{" "}
      <Word label="near" value={s.place} on={s.place !== usual.place} onPick={place => onPick({ place })} options={[...new Set([usual.place, s.place, ...places])].map(p => [p, p] as const)} />, free by{" "}
      <span className={cx("hm-word", s.moveIn !== usual.moveIn && "on")}>
        <DateInput
          aria-label="free by"
          key={s.moveIn}
          defaultValue={s.moveIn ?? ""}
          onBlur={e => e.target.value !== (s.moveIn ?? "") && onPick({ moveIn: e.target.value || null })}
          onKeyDown={e => e.key === "Enter" && e.currentTarget.blur()}
        />
      </span>
    </div>
  );
}

// A word you can change: a select laid invisibly over its own text, so it sits
// in a line like any other word.
function Word({
  label,
  value,
  options,
  on,
  onPick,
}: {
  label: string;
  value: string | number;
  options: readonly (readonly [string | number, string])[];
  on: boolean;
  onPick: (value: string) => void;
}) {
  return (
    <span className={cx("hm-word", on && "on")}>
      <span aria-hidden="true">{options.find(([v]) => v === value)?.[1]}</span>
      <select aria-label={label} value={value} onChange={e => onPick(e.target.value)}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </span>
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
