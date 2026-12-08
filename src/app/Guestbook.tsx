"use client";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { LocalDate } from "@/components/LocalDate";
import { api, errorMessage } from "@/lib/api";
import type { GuestbookNote } from "@/lib/types";

const NAME_KEY = "guestbook:name";

export function Guestbook({ initial, owner }: { initial: GuestbookNote[]; owner: boolean }) {
  const [notes, setNotes] = useState(initial);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState<number | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // remember who you are from last time
  useEffect(() => setName(localStorage.getItem(NAME_KEY) || ""), []);

  async function sign(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (!name.trim()) {
      setStatus("add your name");
      nameRef.current?.focus();
      return;
    }
    if (!message.trim()) {
      setStatus("write a note");
      messageRef.current?.focus();
      return;
    }
    setBusy(true);
    setStatus("signing...");
    try {
      const note = await api<GuestbookNote>("/api/guestbook", { body: { name, message } });
      localStorage.setItem(NAME_KEY, name.trim());
      setNotes(list => [note, ...list]);
      setMessage("");
      setStatus("thanks for signing!");
    } catch (err) {
      setStatus(errorMessage(err, "couldn't sign, try again"));
    }
    setBusy(false);
  }

  // owner only: a second tap confirms, so a stray one can't delete
  async function remove(id: number) {
    if (armed !== id) return setArmed(id);
    try {
      await api(`/api/guestbook/${id}`, { method: "DELETE" });
      setNotes(list => list.filter(n => n.id !== id));
    } catch {
      setStatus("couldn't delete that");
    }
    setArmed(null);
  }

  // Enter in the name hops to the note; Cmd/Ctrl+Enter in the note signs
  const nameKey = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      messageRef.current?.focus();
    }
  };
  const messageKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      formRef.current?.requestSubmit();
    }
  };

  return (
    <aside className="guestbook">
      <h2>guestbook</h2>
      <form ref={formRef} className="gb-form" autoComplete="off" onSubmit={sign}>
        <input
          ref={nameRef}
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={nameKey}
          placeholder="your name"
          maxLength={50}
          autoComplete="nickname"
          enterKeyHint="next"
          aria-label="your name"
        />
        <textarea
          ref={messageRef}
          value={message}
          onChange={e => setMessage(e.target.value)}
          onKeyDown={messageKey}
          placeholder="leave a note..."
          maxLength={500}
          enterKeyHint="send"
          aria-label="your note"
        />
        <button type="submit" disabled={busy}>
          sign
        </button>
        <span className="gb-status" aria-live="polite">
          {status}
        </span>
      </form>
      <ul className="gb-entries">
        {notes.map(n => (
          <li key={n.id}>
            <strong>{n.name}</strong> <LocalDate value={n.createdAt} />
            {owner && (
              <button
                type="button"
                className={armed === n.id ? "gb-del armed" : "gb-del"}
                onClick={() => remove(n.id)}
                aria-label="delete this entry"
              >
                {armed === n.id ? "delete?" : "×"}
              </button>
            )}
            <p>{n.message}</p>
          </li>
        ))}
      </ul>
    </aside>
  );
}
