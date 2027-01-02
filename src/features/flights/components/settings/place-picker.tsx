"use client";
import { HaulIcon } from "@/components/haul-icon";
import type { Airport, Destination } from "@/features/flights/server/flights";
import { placeName, type HaulOf } from "@/features/flights/lib/hauls";
import { Picker } from "./picker";

// how big an airport is next to the others found: so you know which to fly into
const SIZE_LABEL = { main: "main airport", big: "big", small: "small" } as const;

// "+ place": your places first (by name), then any airport. `known` is every
// code you already have, so an airport is only "new" if it isn't one of them
// (else picking it would add it twice).
export function PlacePicker({
  label = "+ place",
  title,
  many,
  places,
  known = places.map(p => p.code),
  chosen,
  haulOf,
  onPick,
  onNew,
}: {
  label?: string;
  title?: string;
  many?: boolean;
  places: Destination[];
  known?: string[];
  chosen: string[];
  haulOf: HaulOf;
  onPick: (code: string) => void;
  onNew: (a: Airport) => void;
}) {
  return (
    <Picker label={label} title={title} many={many}>
      {({ needle, airports, err, picked }) => {
        const mine = places
          .filter(p => !needle || p.name.toLowerCase().includes(needle) || p.code.toLowerCase().includes(needle))
          .sort((a, b) => a.name.localeCompare(b.name));
        const others = airports.filter(a => !known.includes(a.iata));
        return (
          <>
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
              <button key={a.iata} type="button" onClick={() => { onNew(a); picked(); }}>
                {many && <b className="tick" aria-hidden="true" />}
                {placeName(a)} <i>{a.iata}</i>
                {a.size && <b className={`tag ${a.size}`}>{SIZE_LABEL[a.size]}</b>}
                <span>{[a.city !== placeName(a) && a.city, a.region, a.country].filter(Boolean).join(", ")}</span>
              </button>
            ))}
            {!mine.length && !others.length && (
              <p className="hint">{err ?? (needle.length < 2 ? "type a city" : airports.length ? "already added" : "no match")}</p>
            )}
          </>
        );
      }}
    </Picker>
  );
}
