"use client";
import { useEffect, useRef, useState } from "react";
import { AuthControl } from "@/components/AuthControl";
import { flash } from "@/components/Flash";
import { LocalDate } from "@/components/LocalDate";
import { SiteNav } from "@/components/SiteNav";
import { api } from "@/lib/api";
import { typingIn, useLatest } from "@/lib/hooks";
import { BOOK_CATEGORIES, type Book, type BookDraft } from "@/lib/types";
import { BookForm, clearDraft, loadDraft } from "./BookForm";

// null = everything; otherwise favorites, the reading queue, or one category
type Filter = null | "favorites" | "queue" | (typeof BOOK_CATEGORIES)[number];

const isQueue = (b: Book) => b.status === "queue";
const byRecent = (a: Book, b: Book) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id;

function matches(b: Book, f: Filter) {
  if (f === "queue") return isQueue(b);
  if (f === "favorites") return b.favorite;
  return !f || b.category === f;
}

export function Bookshelf({ initial, owner, shared }: { initial: Book[]; owner: boolean; shared: BookDraft | null }) {
  const [books, setBooks] = useState(initial);
  const [filter, setFilter] = useState<Filter>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  // the add form at the top; `key` remounts it fresh for each new add
  const [adding, setAdding] = useState<{ key: number; draft: BookDraft | null } | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const addSlot = useRef<HTMLDivElement>(null);

  function startAdd(draft?: BookDraft) {
    setAdding({ key: Date.now(), draft: draft ?? loadDraft() });
    setOpenId(null);
    setEditingId(null);
    setArmed(null);
  }

  // Close whichever form is open. An add in progress is kept as a draft, so
  // this is never destructive; the form's cancel button discards it.
  function closeForm() {
    setAdding(null);
    setEditingId(null);
  }

  useEffect(() => {
    addSlot.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [adding?.key]);

  // a share-sheet add arrives in the URL; open it and tidy the address bar
  useEffect(() => {
    if (!shared) return;
    history.replaceState(null, "", "/bookshelf");
    startAdd(shared);
  }, [shared]);

  // n or a: add. Escape: close the form. (Cmd/Ctrl+Enter saving is the form's.)
  const keys = useLatest((e: KeyboardEvent) => {
    if (e.key === "Escape" && (adding || editingId != null)) {
      e.preventDefault();
      closeForm();
    } else if (
      owner && !adding && !typingIn(e) && !e.metaKey && !e.ctrlKey && !e.altKey &&
      (e.key === "n" || e.key === "a")
    ) {
      e.preventDefault();
      startAdd();
    }
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [keys]);

  function added(book: Book) {
    setBooks(list => [book, ...list]);
    setAdding(null);
    // make sure the new entry is actually visible
    if (!matches(book, filter)) setFilter(null);
    flash(isQueue(book) ? "added to your list" : "added");
  }

  function replaced(book: Book) {
    setBooks(list => list.map(b => (b.id === book.id ? book : b)));
  }

  async function remove(id: number) {
    if (armed !== id) return setArmed(id);
    try {
      await api(`/api/bookshelf/${id}`, { method: "DELETE" });
      setBooks(list => list.filter(b => b.id !== id));
      setArmed(null);
    } catch {
      flash("couldn't delete that");
    }
  }

  async function markRead(id: number) {
    try {
      replaced(await api<Book>(`/api/bookshelf/${id}`, { method: "PATCH", body: { status: "read" } }));
      // straight into edit, so the score and notes can go in right away
      setAdding(null);
      setEditingId(id);
    } catch {
      flash("couldn't update that");
    }
  }

  function toggle(id: number) {
    if (editingId === id) return;
    setOpenId(openId === id ? null : id);
    setEditingId(null);
    setArmed(null);
  }

  const list = books.filter(b => matches(b, filter)).sort(byRecent);

  const tabs: { key: Exclude<Filter, null>; label: string; count: number }[] = [
    { key: "favorites" as const, label: "★ favorites", count: books.filter(b => b.favorite).length },
    { key: "queue" as const, label: "on my list", count: books.filter(isQueue).length },
    ...BOOK_CATEGORIES.map(c => ({ key: c, label: c, count: books.filter(b => b.category === c).length })),
  ].filter(t => t.count);

  return (
    <>
      <div className="bar">
        <SiteNav current="bookshelf" />
        <span className="spacer" />
        {owner && (
          <button type="button" onClick={() => startAdd()} title="add (n)">
            + add
          </button>
        )}
        <AuthControl owner={owner} here="/bookshelf" />
      </div>

      <header className="masthead">
        <h1>
          my notes<sup>({books.length})</sup>
        </h1>
        <p className="sub">things i loved.</p>
      </header>

      <div className="controls">
        <span className="filter-label">/ filter</span>
        <nav className="filters">
          {tabs.map(t => (
            <button
              key={t.key}
              type="button"
              className={t.key === filter ? "tab active" : "tab"}
              aria-pressed={t.key === filter}
              onClick={() => {
                setFilter(t.key === filter ? null : t.key);
                setArmed(null);
              }}
            >
              {t.label} <span className="cnt">{t.count}</span>
            </button>
          ))}
          {filter && (
            <button type="button" className="clear" onClick={() => setFilter(null)}>
              clear
            </button>
          )}
        </nav>
      </div>

      <main className="shelf">
        {adding && (
          <div className="addslot" ref={addSlot}>
            <BookForm
              key={adding.key}
              initial={adding.draft}
              onSaved={added}
              onCancel={() => {
                clearDraft();
                closeForm();
              }}
            />
          </div>
        )}

        {list.length === 0 ? (
          !adding && (
            <p className="bare">
              {filter === "queue" ? "nothing on the list yet." : books.length ? "nothing matches." : "no notes yet."}
            </p>
          )
        ) : (
          <>
            <div className="listhead">
              <span className="lh-date">/ added</span>
              <span>/ name</span>
              <span className="lh-type">/ type</span>
              <span />
            </div>
            <div className="rows">
              {list.map(b => (
                <Entry
                  key={b.id}
                  book={b}
                  open={b.id === openId || b.id === editingId}
                  owner={owner}
                  armed={armed === b.id}
                  onToggle={() => toggle(b.id)}
                  onMarkRead={() => markRead(b.id)}
                  onDelete={() => remove(b.id)}
                  onEdit={() => {
                    setAdding(null);
                    setEditingId(b.id);
                    setArmed(null);
                  }}
                  form={
                    b.id === editingId ? (
                      <BookForm
                        initial={b}
                        editId={b.id}
                        onSaved={book => {
                          replaced(book);
                          setEditingId(null);
                          setOpenId(book.id);
                        }}
                        onCancel={closeForm}
                      />
                    ) : null
                  }
                />
              ))}
            </div>
            <p className="showing">
              {list.length} of {books.length} shown
            </p>
          </>
        )}
      </main>

      {owner && !adding && (
        <button type="button" className="fab" aria-label="add to the bookshelf" onClick={() => startAdd()}>
          +
        </button>
      )}
    </>
  );
}

function Entry({
  book: b,
  open,
  owner,
  armed,
  onToggle,
  onMarkRead,
  onEdit,
  onDelete,
  form,
}: {
  book: Book;
  open: boolean;
  owner: boolean;
  armed: boolean;
  onToggle: () => void;
  onMarkRead: () => void;
  onEdit: () => void;
  onDelete: () => void;
  // the edit form, when this entry is being edited
  form: React.ReactNode;
}) {
  const queued = isQueue(b);
  return (
    <article className={open ? "entry open" : "entry"}>
      <button type="button" className="row" onClick={onToggle} aria-expanded={open}>
        <span className="r-date">
          <LocalDate value={b.createdAt} options={{ month: "short", day: "numeric", year: "2-digit" }} />
        </span>
        <span className="r-name">
          <span className="marker" aria-hidden="true" />
          <span className="r-title">{b.title}</span>
          {b.favorite && (
            <span className="r-fav" aria-label="favorite">
              ★
            </span>
          )}
          {b.author && <span className="r-by">{b.author}</span>}
        </span>
        {queued ? <span className="r-type todo">to read</span> : <span className="r-type">{b.medium || b.category}</span>}
        <span className="r-x" aria-hidden="true">
          +
        </span>
      </button>

      {form ??
        (open && (
          <div className="panel">
            <div className="panel-top">
              <span className="k">
                {b.category}
                {b.medium && ` · ${b.medium}`}
              </span>
              {b.url && /^https?:\/\//i.test(b.url) && (
                <a className="open" href={b.url} target="_blank" rel="noopener noreferrer">
                  open ↗
                </a>
              )}
              {!queued && <span className="love">♥ {b.love}</span>}
              {b.favorite && <span className="fav">★ favorite</span>}
              {b.readingTime && <span>{b.readingTime}m read</span>}
              <span>
                added <LocalDate value={b.createdAt} options={{ month: "short", day: "numeric", year: "numeric" }} />
              </span>
            </div>
            <Tags tags={b.tags} />
            {b.writeup ? (
              <div className="writeup">
                <Linkified text={b.writeup} />
              </div>
            ) : (
              <div className="writeup empty">no notes yet</div>
            )}
            {owner && (
              <div className="panel-actions">
                {queued && (
                  <button type="button" className="mark" onClick={onMarkRead}>
                    ✓ mark as read
                  </button>
                )}
                <button type="button" onClick={onEdit}>
                  edit
                </button>
                <button type="button" className={armed ? "armed" : undefined} onClick={onDelete}>
                  {armed ? "remove?" : "delete"}
                </button>
              </div>
            )}
          </div>
        ))}
    </article>
  );
}

function Tags({ tags }: { tags: string | null }) {
  const list = (tags || "")
    .split(",")
    .map(t => t.trim())
    .filter(Boolean);
  if (!list.length) return null;
  return (
    <div className="tags">
      {list.map((t, i) => (
        <span key={i} className="tag">
          {t}
        </span>
      ))}
    </div>
  );
}

// Text with its bare http(s) URLs turned into links.
function Linkified({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s<]+)/g).map((part, i) =>
    i % 2 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  );
}
