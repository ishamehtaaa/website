"use client";
import { useEffect, useRef, useState } from "react";
import { Chip } from "@/components/chips";
import { ConfirmButton } from "@/components/confirm-button";
import { flash } from "@/components/flash";
import { LocalDate } from "@/components/local-date";
import { Out } from "@/components/out";
import { Status } from "@/components/sun";
import { Tabs } from "@/components/tabs";
import { TopBar } from "@/components/top-bar";
import { api } from "@/lib/api";
import { typingIn } from "@/lib/hooks";
import { okToLeave } from "@/lib/unsaved";
import { BOOK_CATEGORIES, type Book, type BookDraft } from "@/lib/types";
import { clip } from "@/lib/text";
import { isHttpUrl } from "@/lib/url";
import { BookForm, clearDraft, loadDraft } from "./book-form";

// "#…" is a tag, picked on an open entry
type Filter = "favorites" | "queue" | (typeof BOOK_CATEGORIES)[number] | `#${string}`;
const FILTERS: Filter[] = ["favorites", "queue", ...BOOK_CATEGORIES];

const isQueue = (b: Book) => b.status === "queue";

const tagsOf = (b: Book) => [...new Set((b.tags ?? "").split(",").map(t => t.trim()).filter(Boolean))];

const matches = (b: Book, f: Filter) =>
  f.startsWith("#") ? tagsOf(b).some(t => t.toLowerCase() === f.slice(1).toLowerCase()) : f === "queue" ? isQueue(b) : f === "favorites" ? b.favorite : b.category === f;

// What's open, at most one thing: the add form at the top (`key` remounts it
// fresh for each new add), or one entry, maybe being edited.
type Panel =
  | { kind: "add"; key: number; draft: BookDraft | null }
  | { kind: "entry"; id: number; editing?: boolean }
  | null;

export function Bookshelf({ initial, owner, shared }: { initial: Book[]; owner: boolean; shared: BookDraft | null }) {
  const [books, setBooks] = useState(initial);
  const [filter, setFilter] = useState<Filter | null>(null);
  // a share-sheet add arrives in the URL and opens straight away
  const [panel, setPanel] = useState<Panel>(shared && { kind: "add", key: 0, draft: shared });
  const addSlot = useRef<HTMLDivElement>(null);
  const adding = panel?.kind === "add" ? panel : null;
  const entry = panel?.kind === "entry" ? panel : null;
  const editingId = entry?.editing ? entry.id : null;

  function startAdd() {
    // already adding: just go to it
    if (adding) return addSlot.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    if (okToLeave()) setPanel({ kind: "add", key: Date.now(), draft: loadDraft() });
  }

  // Close whichever form is open (an entry being edited stays open). An add in
  // progress is kept as a draft, and an edit asks before it's lost; an add's
  // cancel button discards it.
  const closeForm = () => okToLeave() && setPanel(p => (p?.kind === "entry" ? { kind: "entry", id: p.id } : null));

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
    if (filter && !matches(book, filter)) setFilter(null);
    flash(isQueue(book) ? "added to your list" : "added");
  }

  function replaced(book: Book) {
    setBooks(list => list.map(b => (b.id === book.id ? book : b)));
  }

  async function remove(id: number) {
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
    if (editingId === id || !okToLeave()) return;
    setPanel(entry?.id === id ? null : { kind: "entry", id });
  }

  // newest first, as the server sends them and as adds land
  const list = filter ? books.filter(b => matches(b, filter)) : books;

  // a filter that matches nothing or everything isn't offered (unless it's on)
  const filters = FILTERS.filter(f => {
    const count = books.filter(b => matches(b, f)).length;
    return f === filter || (count > 0 && count < books.length);
  });
  if (filter?.startsWith("#")) filters.push(filter);

  return (
    <>
      <TopBar title="bookshelf">
        {owner && (
          <button type="button" className="btn primary towel add" onClick={() => startAdd()} title="add (n)">
            + add
          </button>
        )}
      </TopBar>

      {filters.length > 0 && (
        <Tabs
          label="filter"
          options={filters}
          value={filter}
          onPick={f => setFilter(f === filter ? null : f)}
          show={f => (f === "queue" ? "to read" : f)}
        >
          {filter && (
            <button type="button" className="tab clear" onClick={() => setFilter(null)}>
              clear
            </button>
          )}
        </Tabs>
      )}

      <main>
        {adding && (
          <div className="addslot" ref={addSlot}>
            <BookForm
              key={adding.key}
              initial={adding.draft}
              onSaved={added}
              onCancel={() => {
                const draft: Partial<Book> | null = loadDraft();
                clearDraft();
                closeForm();
                if (draft?.title || draft?.writeup || draft?.url) {
                  const run = () => okToLeave() && setPanel({ kind: "add", key: Date.now(), draft });
                  flash("add discarded", { ms: 6000, action: { label: "undo", run } });
                }
              }}
            />
          </div>
        )}

        {list.length === 0 ? (
          !adding && (
            <p className="note">
              {filter === "queue" ? "nothing to read yet." : books.length ? "nothing matches." : "no notes yet."}
            </p>
          )
        ) : (
          <div className="rows">
              {list.map(b => (
                <Entry
                  key={b.id}
                  book={b}
                  open={b.id === entry?.id}
                  owner={owner}
                  onToggle={() => toggle(b.id)}
                  tag={filter?.startsWith("#") ? filter.slice(1).toLowerCase() : null}
                  onTag={t => setFilter(f => (f?.toLowerCase() === `#${t}`.toLowerCase() ? null : `#${t}`))}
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
        )}
      </main>

      {owner && !adding && editingId == null && (
        <button type="button" className="btn primary towel addbar" onClick={() => startAdd()}>
          + add
        </button>
      )}
    </>
  );
}

function Entry({
  book: b,
  open,
  owner,
  tag,
  onTag,
  onToggle,
  onMarkRead,
  onEdit,
  onDelete,
  form,
}: {
  book: Book;
  open: boolean;
  owner: boolean;
  tag: string | null; // the one the list is filtered by
  onTag: (tag: string) => void;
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
        <span className="r-title">
          {b.title}
          {b.favorite && (
            <span className="r-fav" aria-label="favorite">
              {" "}★
            </span>
          )}
        </span>
        <span className="r-meta">
          {queued && <Status at="night">to read</Status>}
          {[b.author, b.medium || b.category].filter(Boolean).join(" · ")}
          {" · "}
          <LocalDate value={b.createdAt} options={{ month: "short", day: "numeric", year: "numeric" }} />
        </span>
        {!open && !form && b.writeup && <span className="r-excerpt">{preview(b.writeup)}</span>}
      </button>

      {form ??
        (open && (
          <div className="panel">
            <div className="panel-top">
              {!queued && b.love > 0 && <span className="love">♥ {b.love}</span>}
              {b.readingTime && <span>{b.readingTime}m read</span>}
              {b.url && isHttpUrl(b.url) && (
                <Out className="textlink" href={b.url}>
                  open ↗
                </Out>
              )}
            </div>
            {tagsOf(b).length > 0 && (
              <div className="tags" role="group" aria-label="tags">
                {tagsOf(b).map(t => (
                  <Chip key={t} on={t.toLowerCase() === tag} title={`only things tagged ${t}`} onClick={() => onTag(t)}>
                    {t}
                  </Chip>
                ))}
              </div>
            )}
            {b.writeup && (
              <div className="writeup column">
                <Linkified text={b.writeup} />
              </div>
            )}
            {owner && (
              <div className="form-actions">
                {queued && (
                  <button type="button" className="btn good" onClick={onMarkRead}>
                    ✓ mark as read
                  </button>
                )}
                <button type="button" className="btn" onClick={onEdit}>
                  edit
                </button>
                <ConfirmButton onConfirm={onDelete} />
              </div>
            )}
          </div>
        ))}
    </article>
  );
}

// the notes' opening, on one line under a closed entry
const preview = (text: string) => clip(text.replace(/\s+/g, " ").trim(), 160);

// Text with its bare http(s) URLs turned into links.
function Linkified({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s<]+)/g).map((part, i) =>
    i % 2 ? (
      <Out key={i} href={part}>
        {part}
      </Out>
    ) : (
      part
    ),
  );
}
