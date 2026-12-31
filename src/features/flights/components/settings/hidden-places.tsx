"use client";
import { attempt } from "@/components/flash";
import type { Country, FlightSettings, Hidden } from "@/features/flights/server/flights";
import { sameHidden } from "@/features/flights/lib/save-settings";
import { flagOf, placeName } from "@/features/flights/lib/hauls";
import { Picker } from "./picker";
import type { Commit } from "./section";

const COUNTRIES_SHOWN = 4;

// "Curaçao" is found by "curacao"
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// a flag means the whole country
const label = (h: Hidden) => (h.kind === "country" ? `${flagOf(h.code)} ${h.name}` : h.name);

// Everywhere never to suggest, whole countries first. "hide" on a surprise
// adds to it from the flights page (hide-fare.tsx). Each change saves itself.
export function HiddenPlaces({ settings: s, countries, commit }: { settings: FlightSettings; countries: Country[]; commit: Commit }) {
  const list = [...s.hidden].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  const isHidden = (h: Hidden) => s.hidden.some(x => sameHidden(x, h));
  const add = (h: Hidden) => attempt("couldn't hide that", () => commit({ hidden: [...s.hidden, h] }, `${h.name} is hidden`));
  const remove = (h: Hidden) =>
    attempt("couldn't bring that back", () => commit({ hidden: s.hidden.filter(x => !sameHidden(x, h)) }, `${h.name} can show up again`));

  return (
    <section>
      <p className="note">never suggested as a surprise or a cheap fare. you can still put them on a trip.</p>
      <div className="chips hiddens">
        {list.map(h => (
          <span key={`${h.kind}-${h.code}`} className="chip place">
            {label(h)}
            <button type="button" aria-label={`stop hiding ${h.name}`} onClick={() => remove(h)}>
              ×
            </button>
          </span>
        ))}
        <Picker label="+ country or place">
          {({ needle, airports, err, picked }) => {
            const found: { h: Hidden; about: string }[] = [
              ...countries
                .filter(c => needle.length > 1 && plain(c.name).split(/[\s-]+/).some((_, i, words) => words.slice(i).join(" ").startsWith(plain(needle))))
                .slice(0, COUNTRIES_SHOWN)
                .map(c => ({ h: { kind: "country" as const, ...c }, about: "" })),
              ...airports.map(a => ({
                h: { kind: "place" as const, code: a.iata, name: placeName(a) },
                about: [a.region, a.country].filter(Boolean).join(", "),
              })),
            ].filter(f => !isHidden(f.h));
            return (
              <>
                {found.map(({ h, about }) => (
                  <button key={`${h.kind}-${h.code}`} type="button" onClick={() => { add(h); picked(); }}>
                    {label(h)} {h.kind === "place" && <i>{h.code}</i>}
                    {about && <span>{about}</span>}
                  </button>
                ))}
                {!found.length && (
                  <p className="hint">{err ?? (needle.length < 2 ? "type a country or city" : airports.length ? "already hidden" : "no match")}</p>
                )}
              </>
            );
          }}
        </Picker>
      </div>
    </section>
  );
}
