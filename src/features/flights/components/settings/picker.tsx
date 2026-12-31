"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, errorMessage } from "@/lib/api";
import { liftAboveKeyboard, PHONE, usePopover } from "@/lib/hooks";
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
// list. With `many` it stays open until "done"; without, one pick closes it.
export function Picker({
  label,
  many,
  onOpen,
  onClose,
  children,
}: {
  label: string;
  many?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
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
  // height, so typing never resizes (and so never moves) it.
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
            if (window.matchMedia(PHONE).matches) unlift.current = liftAboveKeyboard(e.currentTarget);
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
          {children({ needle: q.trim().toLowerCase(), airports: results, err, picked: () => (many ? setQ("") : pop.close()) })}
        </div>
      </div>
    </div>
  );
}
