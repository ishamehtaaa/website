"use client";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { LocalDate } from "@/components/LocalDate";
import { api, errorMessage } from "@/lib/api";
import { submitOnModEnter, useArmed } from "@/lib/hooks";
import { plural } from "@/lib/text";
import type { GuestbookNote } from "@/lib/types";

const NAME_KEY = "guestbook:name";
const MAX_NOTE = 500;
// the "n left" counter appears once a note gets this close to the limit
const WARN_AT = 100;

type Status = { text: string; tone: "ok" | "error" } | null;

export function Guestbook({ initial, owner }: { initial: GuestbookNote[]; owner: boolean }) {
  const [notes, setNotes] = useState(initial);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed, ready] = useArmed<number>();
  const [fresh, setFresh] = useState<number | null>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // remember who you are from last time
  useEffect(() => {
    try {
      setName(localStorage.getItem(NAME_KEY) || "");
    } catch {
      // Storage is optional, including when the browser blocks it.
    }
  }, []);

  async function sign(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const note = await api<GuestbookNote>("/api/guestbook", { body: { name, message } });
      try {
        localStorage.setItem(NAME_KEY, name.trim());
      } catch {
        // The note has already been saved.
      }
      setNotes(list => [note, ...list]);
      setFresh(note.id);
      setMessage("");
      setStatus({ text: "thanks for signing!", tone: "ok" });
      listRef.current?.scrollTo({ top: 0 });
    } catch (err) {
      setStatus({ text: errorMessage(err, "couldn't sign, try again"), tone: "error" });
    }
    setBusy(false);
  }

  // owner only: a second tap confirms, so a stray one can't delete
  async function remove(id: number) {
    if (armed !== id) return setArmed(id);
    if (!ready()) return;
    try {
      await api(`/api/guestbook/${id}`, { method: "DELETE" });
      setNotes(list => list.filter(n => n.id !== id));
    } catch {
      setStatus({ text: "couldn't delete that", tone: "error" });
    }
    setArmed(null);
  }

  // Enter in the name hops to the note; Cmd/Ctrl+Enter signs
  const nameKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      messageRef.current?.focus();
    }
  };

  const left = MAX_NOTE - message.length;

  return (
    <aside className="guestbook" aria-labelledby="gb-title">
      <h2 id="gb-title">
        guestbook
        {notes.length > 0 && (
          <span className="gb-total">{plural(notes.length, "note")}</span>
        )}
      </h2>
      <form className="gb-form" autoComplete="off" onSubmit={sign} onKeyDown={submitOnModEnter}>
        <input
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={nameKey}
          placeholder="your name"
          maxLength={50}
          required
          autoComplete="nickname"
          enterKeyHint="next"
          aria-label="your name"
        />
        <textarea
          ref={messageRef}
          value={message}
          onChange={e => {
            setMessage(e.target.value);
            if (status?.tone === "ok") setStatus(null);
          }}
          placeholder="leave a note..."
          maxLength={MAX_NOTE}
          required
          enterKeyHint="send"
          aria-label="your note"
        />
        <div className="gb-actions">
          <span className="gb-status" data-tone={status?.tone} aria-live="polite">
            {status?.text ??
              (left <= WARN_AT && (
                <span className={left === 0 ? "gb-left full" : "gb-left"}>{left} left</span>
              ))}
          </span>
          <button type="submit" className="btn primary bottle" disabled={busy}>
            {busy ? "signing…" : "sign"}
          </button>
        </div>
      </form>
      <ul className="gb-entries" ref={listRef}>
        {notes.length === 0 && <li className="gb-empty">no notes yet. be the first to sign!</li>}
        {notes.map(n => (
          <li key={n.id} className={n.id === fresh ? "fresh" : undefined}>
            <div className="gb-meta">
              <strong title={n.name}>{n.name}</strong>
              <LocalDate value={n.createdAt} options={{ month: "short", day: "numeric", year: "numeric" }} />
              {owner && (
                <button
                  type="button"
                  className={armed === n.id ? "gb-del armed" : "gb-del"}
                  onClick={() => remove(n.id)}
                  aria-label={armed === n.id ? `confirm deleting ${n.name}'s note` : `delete ${n.name}'s note`}
                >
                  {armed === n.id ? "delete?" : "×"}
                </button>
              )}
            </div>
            <p>{n.message}</p>
          </li>
        ))}
      </ul>
    </aside>
  );
}
