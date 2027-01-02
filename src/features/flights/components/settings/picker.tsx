"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, errorMessage } from "@/lib/api";
import { endAtKeyboard, liftAboveKeyboard, PHONE, usePopover } from "@/lib/hooks";
import type { Airport } from "@/features/flights/server/flights";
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

/** What's typed (trimmed, lowercase), the airports it finds, and what to call
 *  once something's picked. */
export type Search = { needle: string; airports: Airport[]; err: string | null; picked: () => void };

// A button that opens a search over a list to pick from: places for a trip
// (place-picker.tsx), or somewhere to hide (Hidden.tsx). `children` draws the
// list. With `many` it stays open until "done" and keeps what's typed, so the
// tick shows on what you tapped; without, one pick closes it.
export function Picker({
  label,
  title,
  many,
  children,
}: {
  label: string;
  title?: string; // over the search, on phones
  many?: boolean;
  children: (search: Search) => ReactNode;
}) {
  const [q, setQ] = useState("");
  const pop = usePopover();
  const input = useRef<HTMLInputElement>(null);
  const { results, err } = useAirportSearch(q);
  const unlift = useRef<(() => void) | null>(null);
  useEffect(() => () => unlift.current?.(), []);

  // a popover: the browser closes it on Escape or a tap elsewhere. A bottom
  // sheet on phones, pinned under its button on desktop. Its list has a fixed
  // height, so typing never resizes (and so never moves) it. Picking several
  // takes the whole phone, and the keyboard waits until you tap the search.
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
          if (!many || !window.matchMedia(PHONE).matches) input.current?.focus({ preventScroll: true });
        }}
      >
        {label}
      </button>
      <div
        className={many ? "pop pmany" : "pop"}
        {...pop.panel}
        // searching isn't a change to the form it's in
        onInput={e => e.stopPropagation()}
        onToggle={e => {
          unlift.current?.();
          unlift.current = null;
          if (e.newState === "open") {
            if (window.matchMedia(PHONE).matches) unlift.current = (many ? endAtKeyboard : liftAboveKeyboard)(e.currentTarget);
          } else {
            setQ("");
          }
        }}
      >
        {many && (
          <div className="ptitle">
            {title}
            <button type="button" className="btn" onClick={pop.close}>
              done
            </button>
          </div>
        )}
        <div className="psearch">
          <input
            ref={input}
            type="search"
            enterKeyHint="search"
            aria-label="city, country or airport code"
            placeholder="city, country or airport code"
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={e => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault(); // not the form it's in
              if (window.matchMedia(PHONE).matches) e.currentTarget.blur(); // the keyboard out of the way of the list
            }}
          />
          {many && (
            <button type="button" className="btn" onClick={pop.close}>
              done
            </button>
          )}
        </div>
        <div className="menu plist">
          {children({ needle: q.trim().toLowerCase(), airports: results, err, picked: () => !many && pop.close() })}
        </div>
      </div>
    </div>
  );
}
