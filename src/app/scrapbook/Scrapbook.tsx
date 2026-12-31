"use client";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { attempt, flash } from "@/components/Flash";
import { FriendLinkButton } from "@/components/FriendLink";
import { Field, Modal, useDialogs } from "@/components/Modal";
import { MenuButton } from "@/components/SideNavDrawer";
import { api, errorMessage } from "@/lib/api";
import { typingIn, useLatest, useMediaQuery } from "@/lib/hooks";
import type { Access, BoardSummary, Item } from "@/lib/types";
import { isHttpUrl } from "@/lib/url";
import { firstVisit } from "@/lib/storage";
import { BoardControls } from "./BoardControls";
import { ItemView, type Pos } from "./ItemView";
import { useHistory, useMoves, type Step } from "./moves";
import { PhotoEditor } from "./PhotoEditor";

type Point = { x: number; y: number };

// Phones get their own layout: items carry a separate mx/my/mscale, so a phone
// and a desktop can arrange the same board without undoing each other. Same
// line as the CSS breakpoint.
const PHONE = "(max-width: 640px)";

const UNDO_MS = 6000;
const HINTED = "scrapbook:hinted";

// people paste "example.com" without the scheme
const withScheme = (url: string) => (/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`);

const boardHref = (b: BoardSummary) => (b.isDefault ? "/scrapbook" : `/scrapbook/${b.slug}`);

export function Scrapbook({
  board,
  initialItems,
  boards,
  access,
  shareUrl,
}: {
  board: BoardSummary;
  initialItems: Item[];
  // the boards this viewer can switch between (none for strangers)
  boards: BoardSummary[];
  access: Access;
  shareUrl: string | null;
}) {
  const [items, setItems] = useState(initialItems);
  const [selected, setSelected] = useState<number | null>(null);
  const [dropping, setDropping] = useState(false);
  const phone = useMediaQuery(PHONE);
  const { dialog, ask, confirm } = useDialogs();
  const latest = useLatest(items);
  const history = useHistory();
  const moves = useMoves(items, setItems, history);

  const barRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const els = useRef(new Map<number, HTMLDivElement>());

  // ---- layout ----

  // Items never arranged on a phone get flowed into one centred column, in the
  // desktop's reading order, so a collage made for a wide screen still fits.
  // Not saved: an item gets its own phone spot once it's moved on a phone.
  const [flow, setFlow] = useState<Record<number, Point>>({});
  const [imagesLoaded, imageLoaded] = useReducer((n: number) => n + 1, 0);

  useLayoutEffect(() => {
    const next: Record<number, Point> = {};
    if (phone) {
      const vw = document.documentElement.clientWidth;
      let top = 24;
      const unplaced = items.filter(it => it.mx == null).sort((a, b) => a.y - b.y || a.x - b.x);
      for (const it of unplaced) {
        const el = els.current.get(it.id);
        if (!el) continue;
        next[it.id] = { x: Math.max(12, Math.round((vw - el.offsetWidth) / 2)), y: top };
        top += el.offsetHeight + 28;
      }
    }
    setFlow(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [phone, items, imagesLoaded]);

  const posOf = (it: Item): Pos => {
    const rotation = it.rotation;
    if (!phone) return { x: it.x, y: it.y, scale: it.scale, rotation };
    if (it.mx != null && it.my != null) return { x: it.mx, y: it.my, scale: it.mscale ?? 1, rotation };
    return { ...(flow[it.id] ?? { x: it.x, y: it.y }), scale: it.scale, rotation };
  };

  // The board is at least the screen, and grows to take in every item so
  // nothing is out of scrolling reach. The fixed toolbar sits over its top, so
  // the board starts below it.
  const fitBoard = useCallback(() => {
    const boardEl = boardRef.current;
    if (!boardEl) return;
    boardEl.style.marginTop = `${(barRef.current?.offsetHeight ?? 0) + 16}px`;
    const b = boardEl.getBoundingClientRect();
    let right = 0;
    let bottom = 0;
    for (const el of els.current.values()) {
      const r = el.getBoundingClientRect();
      right = Math.max(right, r.right - b.left);
      bottom = Math.max(bottom, r.bottom - b.top);
    }
    const margin = 80;
    boardEl.style.minWidth = `${Math.max(right + margin, window.innerWidth)}px`;
    boardEl.style.minHeight = `${Math.max(bottom + margin, window.innerHeight - boardEl.offsetTop)}px`;
  }, []);

  useLayoutEffect(fitBoard, [fitBoard, items, flow, phone, imagesLoaded]);

  useEffect(() => {
    window.addEventListener("resize", fitBoard);
    const bar = new ResizeObserver(fitBoard);
    if (barRef.current) bar.observe(barRef.current);
    return () => {
      window.removeEventListener("resize", fitBoard);
      bar.disconnect();
    };
  }, [fitBoard]);

  // ---- moving things ----

  function register(id: number, el: HTMLDivElement | null) {
    if (el) els.current.set(id, el);
    else els.current.delete(id);
  }

  // Phones save to the phone layout only; rotation and stacking are shared.
  const layout = (pos: Pos) => {
    const x = Math.round(pos.x);
    const y = Math.round(pos.y);
    const { scale, rotation } = pos;
    return phone ? { mx: x, my: y, mscale: scale, rotation } : { x, y, scale, rotation };
  };

  function place(id: number, pos: Pos) {
    const item = items.find(it => it.id === id);
    if (item) moves.move(id, layout(posOf(item)), layout(pos));
  }

  // Gone from the board at once, but only deleted when its undo runs out (or I
  // leave), so undo brings back the very same thing, photo and all.
  const removing = useRef(new Map<number, { item: Item; timer: ReturnType<typeof setTimeout> }>());

  function putBack(id: number) {
    const gone = removing.current.get(id);
    if (!gone) return;
    clearTimeout(gone.timer);
    removing.current.delete(id);
    setItems(list => [...list, gone.item]);
    flash("put back");
  }

  function removeForGood(id: number) {
    const gone = removing.current.get(id);
    if (!gone) return;
    clearTimeout(gone.timer);
    removing.current.delete(id);
    history.forget(s => s.id === id);
    api(`/api/items/${id}`, { method: "DELETE", keepalive: true }).catch(err => {
      setItems(list => [...list, gone.item]);
      flash(errorMessage(err, "couldn't remove that"));
    });
  }

  function takeOff(step: Step) {
    const { id } = step;
    const item = latest.current.find(it => it.id === id);
    if (!item || removing.current.has(id)) return;
    removing.current.set(id, { item, timer: setTimeout(() => removeForGood(id), UNDO_MS) });
    setSelected(null);
    setItems(list => list.filter(it => it.id !== id));
    flash("removed", {
      ms: UNDO_MS,
      action: {
        label: "undo",
        run: () => {
          putBack(id);
          history.forget(s => s === step);
        },
      },
    });
  }

  function remove(id: number) {
    if (removing.current.has(id)) return;
    const step: Step = { id, undo: () => putBack(id), redo: () => takeOff(step) };
    takeOff(step);
    history.add(step);
  }

  // from the trash (BoardControls)
  const putBackAll = (back: Item[]) => {
    const ids = new Set(back.map(it => it.id));
    ids.forEach(moves.forget);
    setItems(list => [...list.filter(it => !ids.has(it.id)), ...back]);
  };

  useEffect(() => {
    const finish = () => [...removing.current.keys()].forEach(removeForGood);
    window.addEventListener("pagehide", finish);
    return () => {
      window.removeEventListener("pagehide", finish);
      finish();
    };
  }, []);

  // Only the owner can change the contents of an existing item.
  async function edit(id: number) {
    const item = items.find(it => it.id === id);
    if (!item) return;
    async function save(body: { content?: string; caption?: string; crop?: Item["crop"] }) {
      const saved = await api<Pick<Item, "content" | "caption" | "crop">>(`/api/items/${id}`, { method: "PATCH", body });
      setItems(list => list.map(it => it.id === id ? { ...it, ...saved } : it));
    }
    if (item.type === "image") {
      await ask<true>(done => <PhotoEditor item={item} save={save} done={done} />);
      return;
    }
    const change = await ask<{ content?: string; caption?: string }>(done => (
      <Modal
        title={`edit ${item.type}`}
        okLabel="save"
        look="primary plank"
        onCancel={() => done(null)}
        onSubmit={f => {
          const text = (name: string) => (f.has(name) ? String(f.get(name)).trim() : undefined);
          const content = text("content");
          done({ content: item.type === "link" && content ? withScheme(content) : content, caption: text("caption") });
        }}
      >
        {item.type === "note" && (
          <Field label="note">
            <textarea name="content" defaultValue={item.content} maxLength={2000} required />
          </Field>
        )}
        {item.type === "link" && (
          <Field label="url">
            <input name="content" inputMode="url" defaultValue={item.content} maxLength={2000} required />
          </Field>
        )}
        {item.type !== "note" && (
          <Field label="label (optional)">
            <input name="caption" defaultValue={item.caption ?? ""} maxLength={200} />
          </Field>
        )}
      </Modal>
    ));
    if (change) await attempt("couldn't save that", () => save(change));
  }

  // ---- adding things ----

  // Where a new item lands: at a drop point, or around the middle of the
  // screen with a little scatter. Always a slight tilt.
  function freshPlacement(at?: Point) {
    const b = boardRef.current!.getBoundingClientRect();
    const jitter = () => (at ? 0 : Math.round((Math.random() - 0.5) * 160));
    const x = Math.max(12, Math.round((at?.x ?? window.innerWidth / 2) - b.left - 110) + jitter());
    const y = Math.max(12, Math.round((at?.y ?? window.innerHeight / 2) - b.top - 60) + jitter());
    const rotation = Math.round((Math.random() - 0.5) * 80) / 10;
    // on a phone it also gets its phone spot, so it lands where you're looking
    return phone ? { x, y, rotation, mx: x, my: y } : { x, y, rotation };
  }

  async function postItem(body: Record<string, unknown>) {
    const item = await api<Item>(`/api/boards/${board.slug}/items`, { body });
    setItems(list => [...list, item]);
  }

  const addItem = (body: Record<string, unknown>) => attempt("couldn't add that", () => postItem(body));

  // a lone URL becomes a link card; anything else is a note
  function addText(raw: string, at?: Point) {
    const text = raw.trim();
    if (!text) return;
    addItem({ type: isHttpUrl(text) ? "link" : "note", content: text.slice(0, 2000), ...freshPlacement(at) });
  }

  async function addNote() {
    const text = await ask<string>(done => (
      <Modal title="new note" onCancel={() => done(null)} onSubmit={f => done(String(f.get("text") ?? ""))}>
        <Field label="what's on your mind?">
          <textarea name="text" placeholder="type something, or paste a link…" maxLength={2000} />
        </Field>
      </Modal>
    ));
    if (text) addText(text);
  }

  async function addLink() {
    const link = await ask<{ url: string; caption: string }>(done => (
      <Modal
        title="new link"
        onCancel={() => done(null)}
        onSubmit={f => done({ url: String(f.get("url") ?? "").trim(), caption: String(f.get("caption") ?? "") })}
      >
        <Field label="url">
          <input name="url" inputMode="url" placeholder="https://…" required />
        </Field>
        <Field label="label (optional)">
          <input name="caption" placeholder="what is it?" maxLength={200} />
        </Field>
      </Modal>
    ));
    if (!link?.url) return;
    addItem({ type: "link", content: withScheme(link.url), caption: link.caption, ...freshPlacement() });
  }

  // Picker, paste and drop all go through the same preview before upload.
  async function addPhotos(files: FileList | File[], at?: Point) {
    const images = [...files].filter(f => f.type.startsWith("image/"));
    for (const [i, file] of images.entries()) {
      const title = images.length === 1 ? "new photo" : `photo ${i + 1} of ${images.length}`;
      const point = at && { x: at.x + i * 30, y: at.y + i * 30 };
      const added = await ask<true>(done => (
        <PhotoEditor key={i} file={file} title={title} done={done}
          upload={photo => postItem({ type: "image", ...photo, ...freshPlacement(point) })} />
      ));
      if (!added) break;
    }
  }

  const choosePhotos = () => {
    if (!fileInput.current) return;
    fileInput.current.value = "";
    fileInput.current.click();
  };

  // ---- shortcuts, paste and drop (document-wide, so set up once) ----

  const handlers = useLatest({ addNote, addLink, choosePhotos, addText, addPhotos, undo: history.undo, redo: history.redo });

  useEffect(() => {
    if (dialog) return;
    if (!access.edit) {
      const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected(null);
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    }

    // n = note, p = photo, l = link, Escape = deselect, and the usual undo and redo
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setSelected(null);
      if (typingIn(e) || e.altKey) return;
      const h = handlers.current;
      if (e.metaKey || e.ctrlKey) {
        const key = e.key.toLowerCase();
        const back = key === "z" && !e.shiftKey;
        if (!back && key !== "z" && !(key === "y" && e.ctrlKey)) return;
        e.preventDefault();
        return back ? h.undo() : h.redo();
      }
      const action = { n: h.addNote, p: h.choosePhotos, l: h.addLink }[e.key.toLowerCase()];
      if (action) {
        e.preventDefault();
        action();
      }
    };

    // paste outside a text box: a copied photo, link or text goes on the board
    const onPaste = (e: ClipboardEvent) => {
      const data = e.clipboardData;
      if (!data || typingIn(e)) return;
      if ([...data.files].some(f => f.type.startsWith("image/"))) {
        e.preventDefault();
        handlers.current.addPhotos(data.files);
      } else if (data.getData("text/plain").trim()) {
        e.preventDefault();
        handlers.current.addText(data.getData("text/plain"));
      }
    };

    // drop photos, links or text where you want them. A link dragged off one
    // of the board's own cards would otherwise duplicate itself.
    let depth = 0;
    let fromPage = false;
    const droppable = (e: DragEvent) =>
      !fromPage && [...(e.dataTransfer?.types ?? [])].some(t => t === "Files" || t === "text/uri-list" || t === "text/plain");
    const onDragStart = () => (fromPage = true);
    const onDragEnd = () => (fromPage = false);
    const onDragEnter = (e: DragEvent) => {
      if (!droppable(e)) return;
      e.preventDefault();
      depth += 1;
      setDropping(true);
    };
    const onDragOver = (e: DragEvent) => droppable(e) && e.preventDefault();
    const onDragLeave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDropping(false);
    };
    const onDrop = (e: DragEvent) => {
      depth = 0;
      setDropping(false);
      if (!droppable(e) || !e.dataTransfer) return;
      e.preventDefault();
      const at = { x: e.clientX, y: e.clientY };
      const dt = e.dataTransfer;
      if (dt.files.length) return void handlers.current.addPhotos(dt.files, at);
      // uri-list can hold several lines and # comments; take the first URL
      const uri = dt.getData("text/uri-list").split(/\r?\n/).find(l => l && !l.startsWith("#"));
      handlers.current.addText(uri || dt.getData("text/plain"), at);
    };

    const listeners: [EventTarget, string, EventListener][] = [
      [document, "keydown", onKey as EventListener],
      [document, "paste", onPaste as EventListener],
      [document, "dragstart", onDragStart],
      [document, "dragend", onDragEnd],
      [window, "dragenter", onDragEnter as EventListener],
      [window, "dragover", onDragOver as EventListener],
      [window, "dragleave", onDragLeave],
      [window, "drop", onDrop as EventListener],
    ];
    for (const [target, type, fn] of listeners) target.addEventListener(type, fn);
    return () => {
      for (const [target, type, fn] of listeners) target.removeEventListener(type, fn);
    };
  }, [access.edit, handlers, dialog]);

  // the first time there's something to move here on a touchscreen, say how
  const some = items.length > 0;
  useEffect(() => {
    if (!access.edit || !some || !window.matchMedia("(hover: none)").matches) return;
    const timer = setTimeout(() => {
      if (!firstVisit(HINTED)) return;
      flash("hold something to move it, tap it to turn, resize or remove", { ms: 7000 });
    }, 600);
    return () => clearTimeout(timer);
  }, [access.edit, some]);

  // one board alone needs no tabs
  const tabs = boards.length > 1;

  return (
    <>
      <header className="bar topbar" ref={barRef}>
        <MenuButton />
        <h1 className="title">
          {/* the tabs say which board this is; without them, the title does */}
          {tabs || board.isDefault ? (
            "scrapbook"
          ) : (
            <>
              <a href="/scrapbook" className="crumb">
                scrapbook
              </a>{" "}
              / {board.title}
            </>
          )}
        </h1>
        {tabs && (
          <nav className="boards tabs" aria-label="boards">
            {boards.map(b => (
              <a key={b.slug} href={boardHref(b)} className="tab" aria-current={b.slug === board.slug ? "page" : undefined}>
                {b.title}{b.isDefault && " · main"}
                {b.visibility === "private" && " 🔒"}
                {b.visibility === "friends" && " 👥"}
              </a>
            ))}
          </nav>
        )}
        {access.edit && (
          <div className="topbar-end">
            {access.owner && <BoardControls board={board} shareUrl={shareUrl} onPutBack={putBackAll} ask={ask} confirm={confirm} />}
            {board.visibility !== "private" && <FriendLinkButton />}
            <div className="add-controls">
              {history.can.undo && (
                <button type="button" className="btn" onClick={history.undo} title="undo (⌘z)">
                  undo
                </button>
              )}
              {history.can.redo && (
                <button type="button" className="btn" onClick={history.redo} title="redo (⇧⌘z)">
                  redo
                </button>
              )}
              <button type="button" className="btn" onClick={choosePhotos} title="add photos (p)">
                photo
              </button>
              <button type="button" className="btn" onClick={addLink} title="add a link (l)">
                link
              </button>
              <button type="button" className="btn primary towel" onClick={addNote} title="add a note (n)">
                + note
              </button>
            </div>
          </div>
        )}
      </header>

      <div
        className={access.edit ? "board" : "board view-only"}
        ref={boardRef}
        onPointerDown={e => e.target === e.currentTarget && setSelected(null)}
      >
        {items.map(it => (
          <ItemView
            key={it.id}
            item={it}
            pos={posOf(it)}
            editable={access.edit}
            selected={selected === it.id}
            register={register}
            onSelect={setSelected}
            onLift={moves.lift}
            onPlace={place}
            onDelete={remove}
            onEdit={access.owner ? edit : undefined}
            onImageLoad={imageLoaded}
          />
        ))}
      </div>

      {!items.length && <div className="empty note">a little empty in here</div>}
      {dropping && <div className="dropzone">drop to add to the board</div>}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={e => e.target.files && addPhotos(e.target.files)}
      />
      {dialog}
    </>
  );
}
