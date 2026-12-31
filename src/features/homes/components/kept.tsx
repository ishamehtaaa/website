"use client";
import { useRef, useState, type ReactNode } from "react";
import { liftAboveKeyboard, PHONE, usePopover, useSave } from "@/lib/hooks";
import { NAME_LENGTH, type Kept } from "@/features/homes/lib/view";

const FLAGS = ["#6688a6", "#e8664f", "#5d9b62", "#f0a43a", "#b56aa8", "#4f97b8"];

const Flag = ({ color }: { color: string }) => (
  <svg viewBox="0 0 20 24" aria-hidden="true">
    <path d="M4 2v21" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <path className="hm-pennant" d="M5 3l13 4.5L5 12Z" fill={color} />
  </svg>
);

// The searches that are kept, each under its own flag. The one being looked at
// flies at the top of its mast. Only I can keep, change or remove them.
export function KeptSearches({
  kept,
  at,
  changed,
  owner,
  onPick,
  onKeep,
  onUpdate,
  onRename,
  onRemove,
}: {
  kept: Kept[];
  at: Kept;
  changed: boolean; // what's set isn't what's kept
  owner: boolean;
  onPick: (k: Kept) => void;
  onKeep: (name: string) => Promise<unknown>;
  onUpdate: () => void;
  onRename: (name: string) => Promise<unknown>;
  onRemove: () => void;
}) {
  return (
    <div className="hm-kept">
      <div role="group" aria-label="searches">
        {kept.map((k, i) => (
          <button key={k.id} type="button" className="hm-flag" aria-pressed={k.id === at.id} onClick={() => (k.id !== at.id || changed) && onPick(k)}>
            <Flag color={FLAGS[i % FLAGS.length]} />
            <span>{k.name}</span>
          </button>
        ))}
      </div>
      {owner && (
        <div className="hm-kept-do">
          {changed ? (
            <button type="button" className="textlink" onClick={onUpdate}>
              save to {at.name}
            </button>
          ) : (
            <Naming key={`edit ${at.id} ${at.name}`} press="edit" title={`edit ${at.name}`} start={at.name} save="rename" onSave={onRename}>
              {close =>
                kept.length > 1 && (
                  <button type="button" className="btn del" onClick={() => (close(), onRemove())}>
                    remove
                  </button>
                )
              }
            </Naming>
          )}
          <Naming
            key={`new ${at.id} ${changed}`}
            press={changed ? "save as a new search" : "+ new search"}
            title="new search"
            hint={changed ? "with your changes. the old one stays as it was" : `starts as a copy of ${at.name}. change what's floating below, then save it`}
            start=""
            save="add"
            onSave={onKeep}
          />
        </div>
      )}
    </div>
  );
}

// A name to give a search.
function Naming({ press, title, hint, start, save: word, onSave, children }: { press: string; title: string; hint?: string; start: string; save: string; onSave: (name: string) => Promise<unknown>; children?: (close: () => void) => ReactNode }) {
  const pop = usePopover();
  const [name, setName] = useState(start);
  const { busy, error, setError, save } = useSave();
  const input = useRef<HTMLInputElement>(null);
  const unlift = useRef<(() => void) | null>(null);
  return (
    <>
      <button type="button" className="textlink" aria-haspopup="dialog" {...pop.button}>
        {press}
      </button>
      <div
        {...pop.panel}
        className="pop hm-pop"
        role="dialog"
        aria-label={title}
        onToggle={e => {
          unlift.current?.();
          unlift.current = null;
          if (e.newState !== "open") return;
          setName(start);
          setError("");
          if (window.matchMedia(PHONE).matches) unlift.current = liftAboveKeyboard(e.currentTarget);
          input.current?.focus();
        }}
      >
        <div className="hm-sheet-top">
          <h2 className="shead">{title}</h2>
        </div>
        <form
          className="hm-pop-in hm-naming"
          autoComplete="off"
          onSubmit={e => {
            e.preventDefault();
            void save("couldn't save that", async () => {
              await onSave(name);
              pop.close();
            }, { stays: true });
          }}
        >
          <label>
            <span className="label">name</span>
            <input ref={input} className="input" required maxLength={NAME_LENGTH} value={name} onChange={e => setName(e.target.value)} />
          </label>
          {hint && <p className="hint">{hint}</p>}
          {error && <p className="err">{error}</p>}
          <div className="form-actions">
            <button type="submit" className="btn primary" disabled={busy}>
              {word}
            </button>
            {children?.(pop.close)}
          </div>
        </form>
      </div>
    </>
  );
}
