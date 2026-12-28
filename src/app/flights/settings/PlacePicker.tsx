"use client";
import { useEffect, useRef, useState } from "react";
import { HaulIcon } from "@/components/HaulIcon";
import { api, errorMessage } from "@/lib/api";
import { liftAboveKeyboard, usePopover } from "@/lib/hooks";
import type { Airport, Destination } from "@/server/flights";
import { placeName, type HaulOf } from "./hauls";
import "./picker.css";

// Airports matching what's typed, once typing pauses; only the latest
// search's answer counts.
function useAirportSearch(q: string) {
  const [results, setResults] = useState<Airport[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const query = q.trim();
    const n = ++seq.current;
    if (query.length < 2) return;
    const t = setTimeout(async () => {
      try {
        const r = await api<Airport[]>(`/api/flights/airports?q=${encodeURIComponent(query)}`);
        if (n === seq.current) {
          setResults(r);
          setErr(null);
        }
      } catch (e) {
        if (n === seq.current) setErr(errorMessage(e, "search failed"));
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  return { results: q.trim().length < 2 ? [] : results, err };
}

// how big an airport is next to the others found: so you know which to fly into
const SIZE_LABEL = { main: "main airport", big: "big", small: "small" } as const;

// "+ add": your places first (by name), then any airport. `known` is every
// code you already have, so an airport is only "new" if it isn't one of them
// (else picking it would add it twice). With `many` it stays open while you
// tick places on and off, until "done"; without, one pick closes it.
export function PlacePicker({
  label = "+ add",
  many,
  places,
  known = places.map(p => p.code),
  chosen,
  haulOf,
  onPick,
  onNew,
  onOpen,
  onClose,
}: {
  label?: string;
  many?: boolean;
  places: Destination[];
  known?: string[];
  chosen: string[];
  haulOf: HaulOf;
  onPick: (code: string) => void;
  onNew: (a: Airport) => void;
  onOpen?: () => void;
  onClose?: () => void;
}) {
  const [q, setQ] = useState("");
  const pop = usePopover();
  const input = useRef<HTMLInputElement>(null);
  const { results, err } = useAirportSearch(q);

  const needle = q.trim().toLowerCase();
  const mine = places
    .filter(p => !needle || p.name.toLowerCase().includes(needle) || p.code.toLowerCase().includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name));
  const others = results.filter(a => !known.includes(a.iata));
  const picked = () => (many ? setQ("") : pop.close());
  const unlift = useRef<(() => void) | null>(null);
  useEffect(() => () => unlift.current?.(), []);

  // a popover: the browser closes it on Escape or a tap elsewhere. A bottom
  // sheet on phones, pinned under "+ add" on desktop (settings.css). Its list
  // has a fixed height, so typing never resizes (and so never moves) it.
  return (
    <div>
      <button
        type="button"
        className="chip"
        {...pop.button}
        onClick={e => {
          // open and focus inside the tap itself: iOS only raises the
          // keyboard for a focus during a user gesture, not in onToggle
          const el = pop.ref.current;
          if (!el || el.matches(":popover-open")) return; // the default closes it
          e.preventDefault();
          el.showPopover();
          input.current?.focus({ preventScroll: true });
        }}
      >
        {label}
      </button>
      <div
        className="pop"
        {...pop.panel}
        onToggle={e => {
          unlift.current?.();
          unlift.current = null;
          if (e.newState === "open") {
            onOpen?.();
            if (window.matchMedia("(max-width: 640px)").matches) unlift.current = liftAboveKeyboard(e.currentTarget);
          } else {
            setQ("");
            onClose?.();
          }
        }}
      >
        <div className="psearch">
          <input ref={input} type="search" placeholder="city, country or airport code" value={q} onChange={e => setQ(e.target.value)} />
          {many && (
            <button type="button" className="btn" onClick={pop.close}>
              done
            </button>
          )}
        </div>
        <div className="menu plist">
          {mine.map(p => {
            const haul = haulOf(p);
            return (
              <button key={p.code} type="button" aria-pressed={chosen.includes(p.code)} onClick={() => { onPick(p.code); picked(); }}>
                <b className="tick" aria-hidden="true">{chosen.includes(p.code) ? "✓" : ""}</b>
                {p.name} <i>{p.code}</i>
                <span className="phaul">
                  {haul}
                  <HaulIcon haul={haul} />
                </span>
              </button>
            );
          })}
          {others.map(a => (
            <button key={a.iata} type="button" className="new" onClick={() => { onNew(a); picked(); }}>
              {placeName(a)} <i>{a.iata}</i>
              {a.size && <b className={`tag ${a.size}`}>{SIZE_LABEL[a.size]}</b>}
              <span>{[a.city !== placeName(a) && a.city, a.region, a.country].filter(Boolean).join(", ")}</span>
            </button>
          ))}
          {!mine.length && !others.length && (
            <p className="hint">
              {err ?? (needle.length < 2 ? "type a city" : results.length ? "already added" : "no match")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
