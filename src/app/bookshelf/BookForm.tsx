"use client";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { flash } from "@/components/Flash";
import { api, errorMessage } from "@/lib/api";
import { BOOK_CATEGORIES, BOOK_MEDIA, type Book, type BookDraft } from "@/lib/types";

// The add/edit form. The essentials sit up top (few taps on a phone); the rest
// folds into "more details", so adding is: paste or type, then save.

type Values = {
  status: "read" | "queue";
  title: string;
  author: string;
  category: string;
  love: number;
  favorite: boolean;
  writeup: string;
  url: string;
  medium: string;
  readingTime: string;
  tags: string;
};

type Initial = Partial<Book> | BookDraft | null;

function toValues(b: Initial): Values {
  const book = (b ?? {}) as Partial<Book>;
  return {
    status: book.status === "queue" ? "queue" : "read",
    title: book.title ?? "",
    author: book.author ?? "",
    category: book.category ?? "other",
    love: Number(book.love) || 0,
    favorite: !!book.favorite,
    writeup: book.writeup ?? "",
    url: book.url ?? "",
    medium: book.medium ?? "",
    readingTime: book.readingTime ? String(book.readingTime) : "",
    tags: book.tags ?? "",
  };
}

// A half-typed add survives the phone killing the tab while you hop between
// apps to copy something.
const DRAFT_KEY = "bookshelf:draft";

export function loadDraft(): BookDraft | null {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
  } catch {
    return null;
  }
}

export function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {}
}

function saveDraft(v: Values) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...v, readingTime: Number(v.readingTime) || null }));
  } catch {}
}

type Match = { title: string; author: string };
type Preview = { title?: string; author?: string; medium?: string; readingTime?: number };

const isLink = (s: string) => /^https?:\/\/\S+$/i.test(s);

export function BookForm({
  initial,
  editId,
  onSaved,
  onCancel,
}: {
  initial: Initial;
  // the entry being edited; leave out to add a new one
  editId?: number;
  onSaved: (book: Book) => void;
  onCancel: () => void;
}) {
  const isAdd = editId == null;
  const id = useId();
  const [v, setV] = useState(() => toValues(initial));
  const [lookupNote, setLookupNote] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [busy, setBusy] = useState(false);
  // editing an entry that uses the folded-away fields: start with them showing
  const [showMore] = useState(() => !isAdd && !!(v.medium || v.readingTime || v.tags || v.url));
  const titleRef = useRef<HTMLInputElement>(null);
  const authorRef = useRef<HTMLInputElement>(null);
  const suggestTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const suggestSeq = useRef(0);

  const set = (patch: Partial<Values>) => setV(cur => ({ ...cur, ...patch }));

  useEffect(() => {
    if (isAdd) saveDraft(v);
  }, [isAdd, v]);

  // on open: focus the title, and look up a shared link that came without one
  useEffect(() => {
    if (!isAdd) return;
    if (!v.title) titleRef.current?.focus({ preventScroll: true });
    if (v.url && !v.title) lookUp(v.url);
    return () => clearTimeout(suggestTimer.current);
  }, []);

  // fill in what the page says, without overwriting anything already typed
  async function lookUp(url: string) {
    setLookupNote("looking that up…");
    let found: Preview = {};
    try {
      found = await api<Preview>(`/api/bookshelf/lookup?url=${encodeURIComponent(url)}`);
    } catch {}
    setV(cur => ({
      ...cur,
      title: cur.title || found.title || "",
      author: cur.author || found.author || "",
      medium: cur.medium || found.medium || "",
      readingTime: cur.readingTime || (found.readingTime ? String(found.readingTime) : ""),
    }));
    setLookupNote(found.title ? "" : "couldn't read that page — add a title");
    if (!found.title) titleRef.current?.focus();
  }

  // book matches from Open Library as you type a title; stale answers are dropped
  function suggest(q: string) {
    clearTimeout(suggestTimer.current);
    if (q.length < 3) return setMatches([]);
    suggestTimer.current = setTimeout(async () => {
      const seq = ++suggestSeq.current;
      const found = await api<Match[]>(`/api/bookshelf/books?q=${encodeURIComponent(q)}`).catch(() => []);
      if (seq === suggestSeq.current) setMatches(found);
    }, 300);
  }

  function onTitle(value: string) {
    // a pasted link moves to the link field and fills in the rest
    if (isLink(value.trim())) {
      setMatches([]);
      set({ url: value.trim(), title: "" });
      lookUp(value.trim());
    } else {
      set({ title: value });
      suggest(value.trim());
    }
  }

  function pick(m: Match) {
    setV(cur => ({ ...cur, title: m.title, author: m.author || cur.author, medium: cur.medium || "book" }));
    setMatches([]);
    authorRef.current?.focus();
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    // a bare link is still a valid entry: it becomes the title
    const title = v.title.trim() || v.url.trim();
    if (!title) return titleRef.current?.focus();
    setBusy(true);
    try {
      const book = await api<Book>(isAdd ? "/api/bookshelf" : `/api/bookshelf/${editId}`, {
        method: isAdd ? "POST" : "PATCH",
        body: { ...v, title, medium: v.medium || null, readingTime: Number(v.readingTime) || null },
      });
      if (isAdd) clearDraft();
      onSaved(book);
    } catch (err) {
      setBusy(false);
      flash(errorMessage(err, "that didn't save — check your connection and try again"));
    }
  }

  const saveShortcut = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.currentTarget.requestSubmit();
    }
  };


  return (
    <form className="bookform" autoComplete="off" onSubmit={save} onKeyDown={saveShortcut}>
      <div className="frow full seg" role="radiogroup" aria-label="status">
        {(["read", "queue"] as const).map(s => (
          <label key={s}>
            <input type="radio" name="status" checked={v.status === s} onChange={() => set({ status: s })} />
            <span>{s === "read" ? "read it" : "on my list"}</span>
          </label>
        ))}
      </div>

      <div className="frow full">
        <label htmlFor={`${id}-title`}>title or link</label>
        <input
          ref={titleRef}
          id={`${id}-title`}
          value={v.title}
          onChange={e => onTitle(e.target.value)}
          onBlur={() => setTimeout(() => setMatches([]), 150)}
          maxLength={2000}
          placeholder="type a title, or paste a link"
          enterKeyHint="next"
          autoCapitalize="sentences"
        />
        {matches.length > 0 && (
          // pointerdown would blur the title and close the list before the tap lands
          <ul className="suggest" onPointerDown={e => e.preventDefault()}>
            {matches.map((m, i) => (
              <li key={i}>
                <button type="button" onClick={() => pick(m)}>
                  <span>{m.title}</span>
                  {m.author && <span className="s-by">{m.author}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {lookupNote && (
          <span className="hint" aria-live="polite">
            {lookupNote}
          </span>
        )}
      </div>

      <div className="frow">
        <label htmlFor={`${id}-author`}>author</label>
        <input
          ref={authorRef}
          id={`${id}-author`}
          value={v.author}
          onChange={e => set({ author: e.target.value })}
          maxLength={120}
          placeholder="who made it?"
          autoCapitalize="words"
        />
      </div>

      <div className="frow full">
        <span className="label">category</span>
        <div className="chips" role="radiogroup" aria-label="category">
          {BOOK_CATEGORIES.map(c => (
            <label key={c} className="pick">
              <input type="radio" name="category" checked={v.category === c} onChange={() => set({ category: c })} />
              <span>{c}</span>
            </label>
          ))}
        </div>
      </div>

      {v.status === "read" && (
        <div className="frow full love-row">
          <label htmlFor={`${id}-love`}>
            ♥ score <output className="love-out">{v.love}</output>
          </label>
          <input
            id={`${id}-love`}
            type="range"
            min={0}
            max={10}
            step={1}
            value={v.love}
            onChange={e => set({ love: Number(e.target.value) })}
          />
        </div>
      )}

      <div className="frow full check">
        <label>
          <input type="checkbox" checked={v.favorite} onChange={e => set({ favorite: e.target.checked })} /> favorite ★
        </label>
      </div>

      <div className="frow full">
        <label htmlFor={`${id}-writeup`}>writeup</label>
        <textarea
          id={`${id}-writeup`}
          value={v.writeup}
          onChange={e => set({ writeup: e.target.value })}
          maxLength={20000}
          placeholder="learnings, snippets, comments…"
        />
      </div>

      <details className="frow full more" open={showMore || undefined}>
        <summary>more details</summary>
        <div className="more-grid">
          <div className="frow">
            <label htmlFor={`${id}-url`}>link</label>
            <input
              id={`${id}-url`}
              type="url"
              inputMode="url"
              value={v.url}
              onChange={e => set({ url: e.target.value })}
              maxLength={2000}
              placeholder="https://…"
            />
          </div>
          <div className="frow">
            <label htmlFor={`${id}-medium`}>medium</label>
            <select id={`${id}-medium`} value={v.medium} onChange={e => set({ medium: e.target.value })}>
              <option value="">—</option>
              {BOOK_MEDIA.map(m => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </div>
          <div className="frow">
            <label htmlFor={`${id}-rt`}>reading time</label>
            <input
              id={`${id}-rt`}
              type="number"
              inputMode="numeric"
              min={1}
              value={v.readingTime}
              onChange={e => set({ readingTime: e.target.value })}
              placeholder="minutes"
            />
          </div>
          <div className="frow">
            <label htmlFor={`${id}-tags`}>tags</label>
            <input
              id={`${id}-tags`}
              value={v.tags}
              onChange={e => set({ tags: e.target.value })}
              maxLength={300}
              placeholder="comma, separated"
            />
          </div>
        </div>
      </details>

      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={busy}>
          save
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          cancel
        </button>
      </div>
    </form>
  );
}
