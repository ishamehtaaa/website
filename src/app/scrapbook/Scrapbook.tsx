"use client";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { AuthControl } from "@/components/AuthControl";
import { flash } from "@/components/Flash";
import { Field, Modal, useDialogs } from "@/components/Modal";
import { MenuButton } from "@/components/SideNavDrawer";
import { api, errorMessage } from "@/lib/api";
import { typingIn, useLatest, useMediaQuery } from "@/lib/hooks";
import type { BoardSummary, Item } from "@/lib/types";
import { BoardControls } from "./BoardControls";
import { ItemView, type Pos } from "./ItemView";
import { downscale } from "./photos";

type Access = { view: boolean; edit: boolean; owner: boolean };
type Point = { x: number; y: number };

// Phones get their own layout: items carry a separate mx/my/mscale, so a phone
// and a desktop can arrange the same board without undoing each other. Same
// line as the CSS breakpoint.
const PHONE = "(max-width: 640px)";

const isLink = (s: string) => /^https?:\/\/\S+$/i.test(s);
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
  // every board, for the owner's switcher (empty for visitors)
  boards: BoardSummary[];
  access: Access;
  shareUrl: string | null;
}) {
  const [items, setItems] = useState(initialItems);
  const [selected, setSelected] = useState<number | null>(null);
  const [dropping, setDropping] = useState(false);
  const phone = useMediaQuery(PHONE);
  const { dialog, ask, confirm } = useDialogs();

  const barRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const els = useRef(new Map<number, HTMLDivElement>());
  const itemsRef = useLatest(items);
  const phoneRef = useLatest(phone);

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
    if (!phone) return { x: it.x, y: it.y, scale: it.scale };
    if (it.mx != null && it.my != null) return { x: it.mx, y: it.my, scale: it.mscale ?? 1 };
    return { ...(flow[it.id] ?? { x: it.x, y: it.y }), scale: it.scale };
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

  // ---- moving things (callbacks are stable, so items only re-render when theirs changes) ----

  const register = useCallback((id: number, el: HTMLDivElement | null) => {
    if (el) els.current.set(id, el);
    else els.current.delete(id);
  }, []);

  const lift = useCallback((id: number) => {
    setItems(list => {
      const top = Math.max(0, ...list.map(it => it.z));
      const it = list.find(i => i.id === id);
      if (!it || (it.z === top && list.filter(i => i.z === top).length === 1)) return list;
      return list.map(i => (i.id === id ? { ...i, z: top + 1 } : i));
    });
  }, []);

  // Phones save to the phone layout only; rotation and stacking are shared.
  const place = useCallback(
    (id: number, pos: Pos) => {
      const coords = phoneRef.current
        ? { mx: Math.round(pos.x), my: Math.round(pos.y), mscale: pos.scale }
        : { x: Math.round(pos.x), y: Math.round(pos.y), scale: pos.scale };
      setItems(list => list.map(it => (it.id === id ? { ...it, ...coords } : it)));
      const z = itemsRef.current.find(it => it.id === id)?.z;
      api(`/api/items/${id}`, { method: "PATCH", body: { ...coords, z } }).catch(() => flash("couldn't save that move"));
    },
    [itemsRef, phoneRef],
  );

  const remove = useLatest(async (id: number) => {
    if (!(await confirm("remove this from the board?"))) return;
    try {
      await api(`/api/items/${id}`, { method: "DELETE" });
      setItems(list => list.filter(it => it.id !== id));
    } catch (err) {
      flash(errorMessage(err, "couldn't remove that"));
    }
  });
  const onDelete = useCallback((id: number) => remove.current(id), [remove]);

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

  async function addItem(body: Record<string, unknown>) {
    try {
      const item = await api<Item>(`/api/boards/${board.slug}/items`, { body });
      setItems(list => [...list, item]);
    } catch (err) {
      flash(errorMessage(err, "couldn't add that"));
    }
  }

  // a lone URL becomes a link card; anything else is a note
  function addText(raw: string, at?: Point) {
    const text = raw.trim();
    if (!text) return;
    addItem({ type: isLink(text) ? "link" : "note", content: text.slice(0, 2000), ...freshPlacement(at) });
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
          <input name="url" type="url" inputMode="url" placeholder="https://…" required />
        </Field>
        <Field label="label (optional)">
          <input name="caption" placeholder="what is it?" maxLength={200} />
        </Field>
      </Modal>
    ));
    if (!link?.url) return;
    // people paste "example.com" without the scheme
    const url = /^[a-z][a-z0-9+.-]*:/i.test(link.url) ? link.url : `https://${link.url}`;
    addItem({ type: "link", content: url, caption: link.caption, ...freshPlacement() });
  }

  // One photo from the button asks for a caption; several at once, or a paste
  // or drop, go straight on the board, fanned out from the drop point.
  async function addPhotos(files: FileList | File[], at?: Point, quiet = false) {
    const images = [...files].filter(f => f.type.startsWith("image/"));
    if (!images.length) return;
    let caption = "";
    if (images.length === 1 && !quiet) {
      const answer = await ask<string>(done => (
        <Modal title="new photo" onCancel={() => done(null)} onSubmit={f => done(String(f.get("caption") ?? ""))}>
          <Field label="caption (optional)">
            <input name="caption" placeholder="say something…" maxLength={200} />
          </Field>
        </Modal>
      ));
      if (answer === null) return;
      caption = answer;
    }
    if (images.length > 1) flash(`adding ${images.length} photos…`);
    for (const [i, file] of images.entries()) {
      const content = await downscale(file);
      if (!content) {
        flash(`couldn't read ${file.name || "that photo"}`);
        continue;
      }
      const point = at && { x: at.x + i * 30, y: at.y + i * 30 };
      await addItem({ type: "image", content, caption, ...freshPlacement(point) });
    }
  }

  const choosePhotos = () => {
    if (!fileInput.current) return;
    fileInput.current.value = "";
    fileInput.current.click();
  };

  // ---- shortcuts, paste and drop (document-wide, so set up once) ----

  const handlers = useLatest({ addNote, addLink, choosePhotos, addText, addPhotos });

  useEffect(() => {
    if (!access.edit) {
      const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected(null);
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    }

    // n = note, p = photo, l = link, Escape = deselect
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setSelected(null);
      if (typingIn(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const h = handlers.current;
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
        handlers.current.addPhotos(data.files, undefined, true);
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
      if (dt.files.length) return void handlers.current.addPhotos(dt.files, at, true);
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
  }, [access.edit, handlers]);

  return (
    <>
      <div className="bar" ref={barRef}>
        <MenuButton />
        {boards.length > 0 && (
          <nav className="boards tabs" aria-label="boards">
            {boards.map(b => (
              <a key={b.slug} href={boardHref(b)} className={b.slug === board.slug ? "tab active" : "tab"}>
                {b.title}
                {b.visibility === "private" && " 🔒"}
                {b.visibility === "friends" && " 👥"}
              </a>
            ))}
          </nav>
        )}
        {access.edit && (
          <span className="add-controls seg">
            <button type="button" className="btn" onClick={addNote} title="add a note (n)">
              + note
            </button>
            <button type="button" className="btn" onClick={choosePhotos} title="add photos (p)">
              photo
            </button>
            <button type="button" className="btn" onClick={addLink} title="add a link (l)">
              link
            </button>
          </span>
        )}
        {access.owner && <BoardControls board={board} shareUrl={shareUrl} ask={ask} confirm={confirm} />}
        <AuthControl owner={access.owner} here={boardHref(board)} afterLogout="/scrapbook" />
      </div>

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
            z={it.z}
            editable={access.edit}
            selected={selected === it.id}
            register={register}
            onSelect={setSelected}
            onLift={lift}
            onPlace={place}
            onDelete={onDelete}
            onImageLoad={imageLoaded}
          />
        ))}
      </div>

      {!items.length && <div className="empty">a little empty in here</div>}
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
