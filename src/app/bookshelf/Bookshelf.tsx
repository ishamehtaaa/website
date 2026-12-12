"use client";
import { useEffect, useRef, useState } from "react";
import { flash } from "@/components/Flash";
import { LocalDate } from "@/components/LocalDate";
import { TopBar } from "@/components/TopBar";
import { api } from "@/lib/api";
import { typingIn } from "@/lib/hooks";
import { BOOK_CATEGORIES, type Book, type BookDraft } from "@/lib/types";
import { isHttpUrl } from "@/lib/url";
import { BookForm, clearDraft, loadDraft } from "./BookForm";

// null = everything; otherwise favorites, the reading queue, or one category
type Filter = null | "favorites" | "queue" | (typeof BOOK_CATEGORIES)[number];

const isQueue = (b: Book) => b.status === "queue";

function matches(b: Book, f: Filter) {
  if (f === "queue") return isQueue(b);
  if (f === "favorites") return b.favorite;
  return !f || b.category === f;
}

// What's open, at most one thing: the add form at the top (`key` remounts it
// fresh for each new add), or one entry, maybe being edited or with its
// delete armed.
type Panel =
  | { kind: "add"; key: number; draft: BookDraft | null }
  | { kind: "entry"; id: number; editing?: boolean; armed?: boolean }
  | null;

export function Bookshelf({ initial, owner, shared }: { initial: Book[]; owner: boolean; shared: BookDraft | null }) {
  const [books, setBooks] = useState(initial);
  const [filter, setFilter] = useState<Filter>(null);
  // a share-sheet add arrives in the URL and opens straight away
  const [panel, setPanel] = useState<Panel>(shared && { kind: "add", key: 0, draft: shared });
  const addSlot = useRef<HTMLDivElement>(null);
  const adding = panel?.kind === "add" ? panel : null;
  const entry = panel?.kind === "entry" ? panel : null;
  const editingId = entry?.editing ? entry.id : null;

  const startAdd = (draft?: BookDraft) => setPanel({ kind: "add", key: Date.now(), draft: draft ?? loadDraft() });
  const disarm = () => setPanel(p => (p?.kind === "entry" ? { ...p, armed: false } : p));

  // Close whichever form is open (an entry being edited stays open). An add in
  // progress is kept as a draft, so this is never destructive; the form's
  // cancel button discards it.
  const closeForm = () => setPanel(p => (p?.kind === "entry" ? { kind: "entry", id: p.id } : null));

  useEffect(() => {
    addSlot.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [adding?.key]);

  // tidy the share-sheet add out of the address bar
  useEffect(() => {
    if (shared) history.replaceState(null, "", "/bookshelf");
  }, [shared]);

  // n or a: add. Escape: close the form. (Cmd/Ctrl+Enter saving is the form's.)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [adding, editingId, owner]);

  function added(book: Book) {
    setBooks(list => [book, ...list]);
    setPanel(null);
    // make sure the new entry is actually visible
    if (!matches(book, filter)) setFilter(null);
    flash(isQueue(book) ? "added to your list" : "added");
  }

  function replaced(book: Book) {
    setBooks(list => list.map(b => (b.id === book.id ? book : b)));
  }

  async function remove(id: number) {
    if (!(entry?.id === id && entry.armed)) return setPanel({ kind: "entry", id, armed: true });
    try {
      await api(`/api/bookshelf/${id}`, { method: "DELETE" });
      setBooks(list => list.filter(b => b.id !== id));
      setPanel(null);
    } catch {
      flash("couldn't delete that");
    }
  }

  async function markRead(id: number) {
    try {
      replaced(await api<Book>(`/api/bookshelf/${id}`, { method: "PATCH", body: { status: "read" } }));
      // straight into edit, so the score and notes can go in right away
      setPanel({ kind: "entry", id, editing: true });
    } catch {
      flash("couldn't update that");
    }
  }

  function toggle(id: number) {
    if (editingId === id) return;
    setPanel(entry?.id === id ? null : { kind: "entry", id });
  }

  // newest first, as the server sends them and as adds land
  const list = books.filter(b => matches(b, filter));

  const tabs: { key: Exclude<Filter, null>; label: string; count: number }[] = [
    { key: "favorites" as const, label: "★ favorites", count: books.filter(b => b.favorite).length },
    { key: "queue" as const, label: "to read", count: books.filter(isQueue).length },
    ...BOOK_CATEGORIES.map(c => ({ key: c, label: c, count: books.filter(b => b.category === c).length })),
  ]
    // a filter that matches everything narrows nothing, so it isn't offered
    // (unless it's the one that's on)
    .filter(t => t.count && (t.count < books.length || t.key === filter));

  return (
    <>
      <TopBar title="bookshelf">
        {owner && (
          <button type="button" className="btn add" onClick={() => startAdd()} title="add (n)">
            + add
          </button>
        )}
      </TopBar>

      {tabs.length > 0 && (
        <nav className="tabs filters" aria-label="filter">
          {tabs.map(t => (
            <button
              key={t.key}
              type="button"
              className={t.key === filter ? "tab active" : "tab"}
              aria-pressed={t.key === filter}
              onClick={() => {
                setFilter(t.key === filter ? null : t.key);
                disarm();
              }}
            >
              {t.label} <span className="cnt">{t.count}</span>
            </button>
          ))}
          {filter && (
            <button type="button" className="tab clear" onClick={() => setFilter(null)}>
              clear
            </button>
          )}
        </nav>
      )}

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
              {filter === "queue" ? "nothing to read yet." : books.length ? "nothing matches." : "no notes yet."}
            </p>
          )
        ) : (
          <>
            <div className="rows">
              {list.map(b => (
                <Entry
                  key={b.id}
                  book={b}
                  open={b.id === entry?.id}
                  owner={owner}
                  armed={b.id === entry?.id && !!entry.armed}
                  onToggle={() => toggle(b.id)}
                  onMarkRead={() => markRead(b.id)}
                  onDelete={() => remove(b.id)}
                  onEdit={() => setPanel({ kind: "entry", id: b.id, editing: true })}
                  form={
                    b.id === editingId ? (
                      <BookForm
                        initial={b}
                        editId={b.id}
                        onSaved={book => {
                          replaced(book);
                          setPanel({ kind: "entry", id: book.id });
                        }}
                        onCancel={closeForm}
                      />
                    ) : null
                  }
                />
              ))}
            </div>
            {filter && (
              <p className="showing">
                {list.length} of {books.length} shown
              </p>
            )}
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
        <span className="r-name">
          <span className="r-title">{b.title}</span>
          {b.favorite && (
            <span className="r-fav" aria-label="favorite">
              ★
            </span>
          )}
          {b.author && <span className="r-by">{b.author}</span>}
        </span>
        {queued ? <span className="chip accent">to read</span> : <span className="chip">{b.medium || b.category}</span>}
        <span className="r-date">
          <LocalDate value={b.createdAt} options={{ month: "short", day: "numeric", year: "2-digit" }} />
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
              {b.url && isHttpUrl(b.url) && (
                <a className="textlink" href={b.url} target="_blank" rel="noopener noreferrer">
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
                  <button type="button" className="btn good" onClick={onMarkRead}>
                    ✓ mark as read
                  </button>
                )}
                <button type="button" className="btn" onClick={onEdit}>
                  edit
                </button>
                <button type="button" className={armed ? "btn armed" : "btn"} onClick={onDelete}>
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
        <span key={i} className="chip">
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
