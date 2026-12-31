"use client";
import { useState } from "react";
import { useSave } from "@/lib/hooks";
import type { FlightSettings } from "@/features/flights/server/flights";

// Sends the sections that changed to the scanner, and says `done` once they're in.
export type Commit = (part: Partial<FlightSettings>, done: string) => Promise<void>;

// A section's own copy of its settings, saved together or put back. `saved` is
// what the scanner has now.
export function useSection<T>(saved: T, send: (draft: T) => Promise<void>) {
  const [draft, setDraft] = useState(saved);
  const { busy, error, setError, save } = useSave();
  return {
    draft,
    setDraft,
    busy,
    error,
    dirty: JSON.stringify(draft) !== JSON.stringify(saved),
    save: () => save("couldn't save", () => send(draft), { stays: true }),
    cancel() {
      setDraft(saved);
      setError("");
    },
  };
}

// The section's complaint, and save / cancel once something's changed.
export function SectionSave({ section, label }: { section: Omit<ReturnType<typeof useSection>, "draft" | "setDraft">; label: string }) {
  return (
    <>
      {section.error && <p className="err">{section.error}</p>}
      {section.dirty && (
        <div className="form-actions">
          <button type="button" className="btn primary plank" disabled={section.busy} onClick={section.save}>
            {section.busy ? "saving…" : label}
          </button>
          <button type="button" className="btn" disabled={section.busy} onClick={section.cancel}>
            cancel
          </button>
        </div>
      )}
    </>
  );
}

// A number in the middle of a sentence. Empty is null.
export function Num({
  value,
  onChange,
  label,
  step = 1,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
  step?: number;
}) {
  return (
    <input
      className="num"
      type="number"
      inputMode="numeric"
      min={0}
      step={step}
      aria-label={label}
      value={value ?? ""}
      onChange={e => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}
