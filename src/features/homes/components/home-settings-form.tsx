"use client";
import { Chips } from "@/components/chips";
import { DateInput } from "@/components/date-input";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { PLACES } from "@/features/homes/lib/places";
import { BEST_BY, BEST_BY_NAMES, FEATURE_NAMES, FEATURES, SOURCES, type HomeSettings } from "@/features/homes/lib/types";
import { api } from "@/lib/api";
import { submitOnModEnter, useSave } from "@/lib/hooks";
import { flip } from "@/lib/lists";

type NumberKey = { [K in keyof HomeSettings]: HomeSettings[K] extends number ? K : never }[keyof HomeSettings];

export function HomeSettingsForm({ initial }: { initial: HomeSettings }) {
  const router = useRouter();
  const { busy, error, save } = useSave();
  const [draft, setDraft] = useState(initial);
  // numbers and words stay as typed until they're saved
  const [typed, setTyped] = useState<Partial<Record<NumberKey, string>>>({});
  const [words, setWords] = useState(initial.hideWords.join(", "));
  const set = (part: Partial<HomeSettings>) => setDraft(d => ({ ...d, ...part }));

  const submit = () =>
    save("couldn't save", async () => {
      await api("/api/homes/settings", { method: "PUT", body: { ...draft, ...typed, hideWords: words.split(",") } });
      router.push("/homes");
      router.refresh();
    });

  const num = (key: NumberKey, label: string, step = 1) => (
    <label>
      <span className="label">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        required
        value={typed[key] ?? String(draft[key])}
        onChange={e => setTyped(t => ({ ...t, [key]: e.target.value }))}
      />
    </label>
  );
  const chips = <T extends string>(label: string, all: readonly T[], on: T[], pick: (next: T[]) => void, show?: (o: T) => ReactNode) => (
    <div>
      <span className="label">{label}</span>
      <Chips label={label} options={all} on={on} onFlip={o => pick(flip(on, o))} show={show} />
    </div>
  );

  return (
    <form
      className="form hm-form"
      autoComplete="off"
      onKeyDown={submitOnModEnter}
      onSubmit={e => {
        e.preventDefault();
        void submit();
      }}
    >
      <section>
        <h2 className="shead">where</h2>
        <label>
          <span className="label">around</span>
          <input list="hm-places" required value={draft.place} onChange={e => set({ place: e.target.value })} />
          <datalist id="hm-places">
            {Object.keys(PLACES).map(p => (
              <option key={p} value={p} />
            ))}
          </datalist>
          <span className="hint">a neighbourhood from the list, a full Google Maps link, or a point like 49.27, -123.12</span>
        </label>
        {num("radiusKm", "how far, in km", 0.5)}
      </section>

      <section>
        <h2 className="shead">what</h2>
        <div className="hm-pair">
          {num("minRent", "lowest rent", 50)}
          {num("maxRent", "highest rent", 50)}
          {num("minBeds", "bedrooms, at least")}
          {num("minBaths", "bathrooms, at least", 0.5)}
        </div>
        <label>
          <span className="label">free by</span>
          <DateInput value={draft.moveIn ?? ""} onChange={e => set({ moveIn: e.target.value || null })} />
          <span className="hint">hides places that are only free later. Ones that don&apos;t say still show</span>
        </label>
        {chips("must have", FEATURES, draft.must, must => set({ must }), f => FEATURE_NAMES[f])}
        {chips("don't want", FEATURES, draft.avoid, avoid => set({ avoid }), f => FEATURE_NAMES[f])}
        <label>
          <span className="label">hide listings that say</span>
          <input value={words} placeholder="basement, short term" onChange={e => setWords(e.target.value)} />
          <span className="hint">words with commas between</span>
        </label>
      </section>

      <section>
        <h2 className="shead">the sheet</h2>
        <label>
          <span className="label">google sheets link</span>
          <input type="url" value={draft.sheet ?? ""} onChange={e => set({ sheet: e.target.value || null })} />
          <span className="hint">adds its homes to the page, notes and contacts too, and friends see them all. Share it with anyone who has the link</span>
        </label>
      </section>

      <section>
        <h2 className="shead">best picks</h2>
        {chips("what matters", BEST_BY, draft.bestBy, bestBy => set({ bestBy }), b => BEST_BY_NAMES[b])}
        <div className="hm-pair">
          {num("picks", "how many best picks")}
          {num("minPhotos", "photos, at least")}
        </div>
      </section>

      <section>
        <h2 className="shead">checking</h2>
        {chips("sites", SOURCES, draft.sources, sources => set({ sources }))}
        {num("everyMinutes", "minutes between checks, 15 or more")}
        <label className="check">
          <input type="checkbox" checked={draft.paused} onChange={e => set({ paused: e.target.checked })} />
          pause the checks
        </label>
      </section>

      {error && <p className="err">{error}</p>}
      <div className="form-actions stick">
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? "saving…" : "save"}
        </button>
        <a className="btn" href="/homes">
          cancel
        </a>
      </div>
    </form>
  );
}
