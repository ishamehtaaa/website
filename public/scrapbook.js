// ---- helpers (esc, httpUrl, jsonBody, api, flash, sign-in: see common.js) ----

// coalesce a burst of calls (e.g. many images finishing at once) into one run on
// the next frame.
function debounce(fn) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fn(); });
  };
}

// run cb once an item's image has dimensions. Items measured before their image
// loads report ~0 height (CSS gives width but height:auto), which throws off
// board sizing and the mobile column — so anything that measures heights waits
// for this. No image, or already loaded → run immediately.
function whenImageReady(el, cb) {
  const img = el.querySelector("img");
  if (!img || img.complete) return cb();
  img.addEventListener("load", cb, { once: true });
  img.addEventListener("error", cb, { once: true });
}

const board = document.getElementById("board");
const emptyMsg = document.getElementById("empty");
const fileInput = document.getElementById("file-input");
const overlay = document.getElementById("overlay");
const modal = document.getElementById("modal");

let topZ = 0;

// mobile gets its own layout: items carry a separate mx/my/mscale so a phone and
// a desktop can arrange the same board without overwriting each other. The
// breakpoint matches the CSS one; crossing it (rotation, split-screen resize)
// re-renders in place so the right coordinate set applies — a reload here would
// dump scroll position and any open dialog.
const mq = window.matchMedia("(max-width: 640px)");
const mobileMode = () => mq.matches;
mq.addEventListener("change", () => {
  board.querySelectorAll(".item").forEach(el => {
    if (typeof interact !== "undefined") interact(el).unset();
    el.remove();
  });
  if (emptyMsg) emptyMsg.style.display = "";
  loadBoard();
});

// hold-to-lift applies wherever the pointer is a finger — input capability, not
// viewport width (a phone in landscape is still a phone).
const coarsePointer = window.matchMedia("(pointer: coarse)").matches;

// which board this page is showing (?board=slug, default "main"). GET/POST are
// scoped to it; PATCH/DELETE go by item id (the server gates on the item's board).
const slug = new URLSearchParams(location.search).get("board") || "main";
const listUrl = `/api/scrapbook?board=${encodeURIComponent(slug)}`;
let authed = false;

// ---- modal ----
// openModal({ title, fields:[{name,label,type,placeholder}], okLabel })
// resolves to { name: value, ... } on submit, or null on cancel.
function openModal({ title, fields = [], okLabel = "add" }) {
  return new Promise(resolve => {
    modal.innerHTML =
      `<h2>${esc(title)}</h2>` +
      fields.map(f => {
        const id = `f-${f.name}`;
        const ctrl = f.type === "textarea"
          ? `<textarea id="${id}" placeholder="${esc(f.placeholder || "")}"></textarea>`
          : f.type === "select"
          ? `<select id="${id}">${(f.options || []).map(o =>
              `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("")}</select>`
          : `<input id="${id}" type="${f.type || "text"}" placeholder="${esc(f.placeholder || "")}" value="${esc(f.value || "")}" />`;
        return `<div class="field"><label for="${id}">${esc(f.label)}</label>${ctrl}</div>`;
      }).join("") +
      `<div class="actions">
         <button type="button" class="btn-cancel">cancel</button>
         <button type="submit" class="btn-ok">${esc(okLabel)}</button>
       </div>`;

    overlay.showModal();
    const first = modal.querySelector("input, textarea");
    if (first) first.focus();

    let done = false; // Escape fires both oncancel and (via close()) nothing else; guard double-resolution
    function close(result) {
      if (done) return;
      done = true;
      overlay.close();
      modal.onsubmit = null;
      overlay.onmousedown = null;
      overlay.oncancel = null;
      document.removeEventListener("keydown", onKey);
      modal.innerHTML = "";
      resolve(result);
    }

    function submit() {
      const out = {};
      fields.forEach(f => { out[f.name] = (modal.querySelector(`#f-${f.name}`).value || "").trim(); });
      close(out);
    }

    // Escape is the dialog's own job (oncancel below); Cmd/Ctrl+Enter submits
    // from a textarea, plain Enter submits otherwise
    function onKey(e) {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey || e.target.tagName !== "TEXTAREA")) {
        e.preventDefault();
        submit();
      }
    }

    modal.onsubmit = e => { e.preventDefault(); submit(); };
    modal.querySelector(".btn-cancel").onclick = () => close(null);
    overlay.oncancel = () => close(null);
    // the dialog box has zero padding, so a click targeting the dialog itself
    // can only have landed on the ::backdrop
    overlay.onmousedown = e => { if (e.target === overlay) close(null); };
    document.addEventListener("keydown", onKey);
  });
}

// the on-screen keyboard shrinks only the *visual* viewport; the dialog is laid
// out in the layout viewport and a bottom sheet would sit under the keys. Lift
// it by the overlap while it's open. (No-op on desktop: the gap is 0.)
if (window.visualViewport) {
  const vv = window.visualViewport;
  const liftSheet = () => {
    if (!overlay.open) { overlay.style.transform = ""; return; }
    const gap = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    overlay.style.transform = gap ? `translateY(${-gap}px)` : "";
  };
  vv.addEventListener("resize", liftSheet);
  vv.addEventListener("scroll", liftSheet);
}

// styled yes/no, replaces window.confirm
function confirmModal(title, okLabel = "remove") {
  return openModal({ title, fields: [], okLabel }).then(r => r !== null);
}

// ---- render ----
function itemInner(it) {
  if (it.type === "image") {
    return `<img src="${esc(it.content)}" alt="" draggable="false" />` +
      (it.caption ? `<div class="cap">${esc(it.caption)}</div>` : "");
  }
  if (it.type === "link") {
    const cap = it.caption ? `<div class="cap">${esc(it.caption)}</div>` : "";
    return `${cap}<a href="${esc(httpUrl(it.content))}" target="_blank" rel="noopener">${esc(it.content)}</a>`;
  }
  return esc(it.content); // note
}

function renderItem(it) {
  const el = document.createElement("div");
  el.className = `item ${it.type}`;
  el.dataset.id = it.id;
  // on mobile, prefer the item's own mobile position; if it has none yet, drop it
  // at its desktop coords for now — reflowMobile() repositions it after layout.
  const useMobile = mobileMode() && it.mx != null;
  el.style.left = (useMobile ? it.mx : it.x) + "px";
  el.style.top = (useMobile ? it.my : it.y) + "px";
  el.style.zIndex = it.z;
  el.dataset.rot = it.rotation;
  el.dataset.scale = (useMobile ? it.mscale : it.scale) != null
    ? (useMobile ? it.mscale : it.scale) : 1;
  applyTransform(el);
  el.innerHTML = itemInner(it);
  el.insertAdjacentHTML("beforeend",
    '<div class="handle" aria-hidden="true"></div>' +
    '<button type="button" class="del" aria-label="remove from board">×</button>');
  topZ = Math.max(topZ, it.z);
  makeDraggable(el);
  board.appendChild(el);
  if (emptyMsg) emptyMsg.style.display = "none";
  return el;
}

function sizeBoard() {
  const margin = 80;
  const b = board.getBoundingClientRect();
  let maxRight = 0, maxBottom = 0;
  board.querySelectorAll(".item").forEach(el => {
    const r = el.getBoundingClientRect();
    maxRight = Math.max(maxRight, r.right - b.left);
    maxBottom = Math.max(maxBottom, r.bottom - b.top);
  });
  // never smaller than the viewport, but grow to keep every item reachable.
  // The reserved toolbar gutter (board margin-top) already eats into the page, so
  // discount it from the height floor to avoid a permanent sliver of scroll.
  const reserved = parseFloat(board.style.marginTop) || 0;
  board.style.minWidth = Math.max(maxRight + margin, window.innerWidth) + "px";
  board.style.minHeight = Math.max(maxBottom + margin, window.innerHeight - reserved) + "px";
}

// the fixed toolbar overlays the top of the board (and on mobile it wraps into a
// tall stack), so any item near the top sits under it and can't be grabbed —
// there's no scroll-up room at the origin. Reserve a matching gutter above the
// board so the topmost item always clears the bar. This is a per-device render
// offset (board margin, not item coords), so a phone's tall bar never rewrites
// the positions the desktop shares.
function reserveToolbarSpace() {
  const bar = document.getElementById("bar");
  if (!bar || bar.hidden) return;
  board.style.marginTop = (bar.offsetHeight + 16) + "px";
}

// re-fit when the window is resized so shrinking it exposes a scrollable area
// instead of clipping off-screen items (the bar may also rewrap, changing the
// gutter it needs)
window.addEventListener("resize", () => { reserveToolbarSpace(); sizeBoard(); });

// shift any items that live in negative space (off the top/left, where native
// scroll can't reach) back into positive coords, preserving relative layout,
// and persist the correction so it's a one-time fix. gutterY clears the toolbar.
function normalizePositions(rows) {
  if (!rows.length) return;
  // small gutters: clearing the toolbar is now the board's reserved margin
  // (reserveToolbarSpace), so this only nudges items out of unreachable
  // negative space back to a sane top-left.
  const gutterX = 24, gutterY = 24;
  const minX = Math.min(...rows.map(r => r.x));
  const minY = Math.min(...rows.map(r => r.y));
  const dx = minX < gutterX ? gutterX - minX : 0;
  const dy = minY < gutterY ? gutterY - minY : 0;
  if (!dx && !dy) return;
  rows.forEach(r => {
    r.x += dx;
    r.y += dy;
    api(`/api/scrapbook/${r.id}`, jsonBody("PATCH", { x: r.x, y: r.y, rotation: r.rotation, z: r.z }))
      .catch(() => {});
  });
}

function loadBoard() {
  fetch(listUrl)
    .then(r => {
      // 404 = private board we can't see, or no such board. Same response either
      // way, so a board's existence never leaks — just a generic dead end.
      if (r.status === 404) { showDeadEnd(); return null; }
      return r.json();
    })
    .then(rows => {
      if (!rows) return;
      normalizePositions(rows);
      const els = rows.map(renderItem);
      if (mobileMode()) reflowMobile(rows, els);
      sizeBoard();
      // images load async and start at ~0 height, so the first pass above under-
      // measures any item with a photo. Re-run sizing (and the mobile column) as
      // images arrive; the debounce folds a flurry of loads into one relayout.
      const relayout = debounce(() => {
        if (mobileMode()) reflowMobile(rows, els);
        sizeBoard();
      });
      els.forEach(el => whenImageReady(el, relayout));
    });
}

// items not yet arranged on mobile (mx == null) get flowed into a single centred,
// scrollable column in the desktop reading order (top-to-bottom, then
// left-to-right), so a collage laid out for a wide screen becomes a usable strip
// that always fits the phone. These positions are NOT persisted — they regenerate
// deterministically each load until the viewer drags an item, which saves its
// mobile spot. Items that already have a mobile position are left where they are.
function reflowMobile(rows, els) {
  const pending = rows
    .map((it, i) => ({ it, el: els[i] }))
    .filter(p => p.it.mx == null)
    .sort((a, b) => (a.it.y - b.it.y) || (a.it.x - b.it.x));
  const vw = document.documentElement.clientWidth;
  let cursor = 24;       // board-relative; the board's reserved margin clears the bar
  const gap = 28;        // a little air, and slack for tilted items
  for (const { el } of pending) {
    const left = Math.max(12, Math.round((vw - el.offsetWidth) / 2));
    el.style.left = left + "px";
    el.style.top = Math.round(cursor) + "px";
    cursor += el.offsetHeight + gap;
  }
}

// no access (private + no key, or no such board): make the page look like any
// dead link — hide everything and show a plain 404 with a way home.
function showDeadEnd() {
  board.hidden = true;
  document.getElementById("bar").hidden = true;
  document.getElementById("deadend").hidden = false;
  // the owner may just be logged out: offer a way in that comes straight back
  document.querySelector('#deadend a[href^="/login"]').href =
    `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
}

// ---- adding ----
// POST an item, render it, and grow the board to fit. For photos, the grow waits
// on the image so a tall picture near the edge still extends the scrollable area.
function placeNewItem(payload) {
  return fetch(listUrl, jsonBody("POST", payload))
    .then(async r => {
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "couldn't add that");
      return r.json();
    })
    .then(renderItem)
    .then(el => {
      whenImageReady(el, () => growToFit(el));
      return el;
    })
    .catch(err => flash(err.message || "couldn't add that"));
}

// where a new item lands: at `point` (viewport coords of a drop) if given, else
// near the middle of the screen with a small random offset. Always a slight tilt.
function freshPlacement(point) {
  const jitter = () => point ? 0 : Math.round((Math.random() - 0.5) * 160);
  // item coords are board-relative, and the board sits below a reserved toolbar
  // gutter (reserveToolbarSpace), so measure from the board's own corner.
  const b = board.getBoundingClientRect();
  const cx = point ? point.x : window.innerWidth / 2;
  const cy = point ? point.y : window.innerHeight / 2;
  const x = Math.max(12, Math.round(cx - b.left - 110) + jitter());
  const y = Math.max(12, Math.round(cy - b.top - 60) + jitter());
  const place = { x, y, rotation: +((Math.random() - 0.5) * 8).toFixed(1) };
  // on mobile, also seed the item's mobile position (same board-relative spot) so
  // it lands where the viewer is looking instead of being reflowed on next load
  if (mobileMode()) { place.mx = x; place.my = y; }
  return place;
}

// a lone URL becomes a link card; anything else is a sticky note
function addText(text, point) {
  text = text.trim();
  if (!text) return;
  if (/^https?:\/\/\S+$/i.test(text)) {
    placeNewItem({ type: "link", content: text, ...freshPlacement(point) });
  } else {
    placeNewItem({ type: "note", content: text.slice(0, 2000), ...freshPlacement(point) });
  }
}

async function addNote() {
  const r = await openModal({
    title: "new note",
    fields: [{ name: "text", label: "what's on your mind?", type: "textarea", placeholder: "type something, or paste a link…" }],
  });
  if (r && r.text) addText(r.text);
}

async function addLink() {
  const r = await openModal({
    title: "new link",
    fields: [
      { name: "url", label: "url", type: "url", placeholder: "https://…" },
      { name: "caption", label: "label (optional)", type: "text", placeholder: "what is it?" },
    ],
  });
  if (!r || !r.url) return;
  // people paste "example.com" without the scheme; assume https
  const url = /^[a-z][a-z0-9+.-]*:/i.test(r.url) ? r.url : `https://${r.url}`;
  placeNewItem({ type: "link", content: url, caption: r.caption, ...freshPlacement() });
}

function addPhoto() {
  fileInput.value = "";
  fileInput.click();
}

fileInput.addEventListener("change", () => addPhotos(fileInput.files, null, false));

// add one or more photo files. A single photo picked from the button asks for an
// optional caption; several at once, or a paste/drop, go straight on the board.
// `point` is a drop position; several photos fan out from it.
async function addPhotos(files, point, quiet) {
  const images = [...files].filter(f => f.type.startsWith("image/"));
  if (!images.length) return;
  let caption = "";
  if (images.length === 1 && !quiet) {
    const r = await openModal({
      title: "new photo",
      fields: [{ name: "caption", label: "caption (optional)", type: "text", placeholder: "say something…" }],
    });
    if (!r) return; // cancelled
    caption = r.caption;
  }
  if (images.length > 1) flash(`adding ${images.length} photos…`);
  for (const [i, file] of images.entries()) {
    const dataUrl = await downscale(file, 1000);
    if (!dataUrl) { flash(`couldn't read ${file.name || "that photo"}`); continue; }
    const at = point ? { x: point.x + i * 30, y: point.y + i * 30 } : null;
    await placeNewItem({ type: "image", content: dataUrl, caption, ...freshPlacement(at) });
  }
}

// shrink large photos client-side so data URLs stay small, and re-encode anything
// that isn't a plain web image (the server only accepts png/jpeg/gif/webp/avif).
// Resolves to a data URL, or null if the browser can't decode the file.
function downscale(file, maxPx) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const dataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
        if (scale === 1 && /^data:image\/(png|jpeg|gif|webp|avif);/.test(dataUrl)) return resolve(dataUrl);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

// ---- quick add: paste, drag-and-drop, keyboard ----
const canAdd = () => !board.hidden;

// paste anywhere on the page (outside a text box): a copied photo, link or text
// goes straight onto the board
document.addEventListener("paste", e => {
  if (!canAdd() || typingIn(e)) return;
  const dt = e.clipboardData;
  if (!dt) return;
  if ([...dt.files].some(f => f.type.startsWith("image/"))) {
    e.preventDefault();
    addPhotos(dt.files, null, true);
    return;
  }
  const text = dt.getData("text/plain");
  if (text.trim()) { e.preventDefault(); addText(text); }
});

// drop photos (from the desktop or another tab), links or text where you want them
const dropzone = document.getElementById("dropzone");
let dragDepth = 0, draggingFromPage = false;
const droppable = e => canAdd() && !draggingFromPage &&
  [...(e.dataTransfer?.types || [])].some(t => t === "Files" || t === "text/uri-list" || t === "text/plain");
// a link dragged off one of the board's own cards would otherwise duplicate itself
document.addEventListener("dragstart", () => { draggingFromPage = true; });
document.addEventListener("dragend", () => { draggingFromPage = false; });
window.addEventListener("dragenter", e => {
  if (!droppable(e)) return;
  e.preventDefault();
  dragDepth += 1;
  dropzone.hidden = false;
});
window.addEventListener("dragover", e => { if (droppable(e)) e.preventDefault(); });
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropzone.hidden = true;
});
window.addEventListener("drop", e => {
  dragDepth = 0;
  dropzone.hidden = true;
  if (!droppable(e)) return;
  e.preventDefault();
  const point = { x: e.clientX, y: e.clientY };
  const dt = e.dataTransfer;
  if (dt.files.length) return addPhotos(dt.files, point, true);
  // uri-list may hold several lines and # comments; take the first URL
  const uri = (dt.getData("text/uri-list") || "").split(/\r?\n/).find(l => l && !l.startsWith("#"));
  addText(uri || dt.getData("text/plain"), point);
});

// keyboard: n = note, p = photo, l = link
document.addEventListener("keydown", e => {
  if (!canAdd() || typingIn(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  const action = { n: addNote, p: addPhoto, l: addLink }[e.key.toLowerCase()];
  if (action) { e.preventDefault(); action(); }
});

// ---- interaction: drag, resize handle, pinch (+ persist) ----
const MIN_SCALE = 0.3, MAX_SCALE = 4;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function currentScale(el) { return parseFloat(el.dataset.scale) || 1; }

function applyTransform(el) {
  // the trailing scale(var(--lift, 1)) lets CSS "pick up" a dragging item
  // (.item.dragging sets --lift) without fighting this inline transform
  el.style.transform =
    `rotate(${parseFloat(el.dataset.rot) || 0}deg) scale(${currentScale(el)}) scale(var(--lift, 1))`;
}

function bringToFront(el) {
  topZ += 1;
  el.style.zIndex = topZ;
}

// selection = edit mode for one item: reveals its × badge and resize grip.
// tap/click an item to select, tap elsewhere (or Escape) to clear.
function select(el) {
  board.querySelectorAll(".item.selected").forEach(i => {
    if (i !== el) i.classList.remove("selected");
  });
  if (el) el.classList.add("selected");
}
board.addEventListener("pointerdown", e => { if (e.target === board) select(null); });
document.addEventListener("keydown", e => { if (e.key === "Escape") select(null); });

function persist(el) {
  const left = parseFloat(el.style.left);
  const top = parseFloat(el.style.top);
  const sc = currentScale(el);
  // mobile drags save to the mobile columns only; rotation/z are shared across
  // both layouts. On desktop it's the original x/y/scale.
  const pos = mobileMode()
    ? { mx: left, my: top, mscale: sc }
    : { x: left, y: top, scale: sc };
  api(`/api/scrapbook/${el.dataset.id}`, jsonBody("PATCH", {
    ...pos,
    rotation: parseFloat(el.dataset.rot) || 0,
    z: parseInt(el.style.zIndex, 10) || topZ,
  })).catch(() => flash("couldn't save that move"));
}

function makeDraggable(el) {
  // remove from the board (shared by the × badge and desktop double-click)
  const del = async () => {
    if (!(await confirmModal("remove this from the board?"))) return;
    api(`/api/scrapbook/${el.dataset.id}`, { method: "DELETE" })
      .then(() => { el.remove(); sizeBoard(); })
      .catch(() => {});
  };

  el.querySelector(".del").addEventListener("click", del);
  // double-click still works on desktop (and if interact.js somehow fails)
  el.addEventListener("dblclick", del);

  // .item's touch-action allows native panning so plain swipes scroll the
  // board — but once interact owns the touches (post-hold drag, or a pinch),
  // the same moves must NOT also pan the page underneath.
  let interacting = false;
  el.addEventListener("touchmove", e => { if (interacting) e.preventDefault(); },
    { passive: false });

  if (typeof interact === "undefined") return; // library unavailable; static board

  interact(el)
    // tap = select (shows × and the resize grip); tap again or elsewhere clears
    .on("tap", e => {
      if (e.target.closest("a, .handle, .del")) return; // controls own their taps
      select(el.classList.contains("selected") ? null : el);
    })
    .draggable({
      ignoreFrom: "a, .handle, .del", // links stay clickable; grip resizes, × deletes
      // fingers must hold to lift — an immediate drag would make browsing the
      // board impossible (every scroll swipe would move an item). Mice grab
      // instantly: they have no scroll gesture to protect.
      hold: coarsePointer ? 250 : 0,
      // pan the page when the drag nears an edge so an item can be moved across a
      // board larger than the viewport — essential on phones, where the board is
      // almost always bigger than the screen.
      autoScroll: true,
      listeners: {
        start() {
          interacting = true;
          bringToFront(el);
          select(el);
          el.classList.add("dragging");
          if (navigator.vibrate) navigator.vibrate(10); // pickup tick (Android)
        },
        move(e) {
          el.style.left = (parseFloat(el.style.left) + e.dx) + "px";
          el.style.top = (parseFloat(el.style.top) + e.dy) + "px";
        },
        // grow the board to fit only on release: doing it every move shifted the
        // scroll area under the finger and made the drag jitter on touch.
        end() {
          interacting = false;
          el.classList.remove("dragging");
          sizeBoard();
          persist(el);
        },
      },
    })
    .gesturable({
      // two-finger pinch to resize on touch
      listeners: {
        start() { interacting = true; bringToFront(el); el._s0 = currentScale(el); },
        move(e) {
          el.dataset.scale = clamp(el._s0 * e.scale, MIN_SCALE, MAX_SCALE);
          applyTransform(el);
        },
        end() { interacting = false; sizeBoard(); persist(el); },
      },
    });

  // corner grip → scale by dragging relative to the item's centre
  const handle = el.querySelector(".handle");
  if (handle) {
    let cx, cy, d0, s0;
    interact(handle).draggable({
      listeners: {
        start(e) {
          bringToFront(el);
          const r = el.getBoundingClientRect();
          cx = r.left + r.width / 2;
          cy = r.top + r.height / 2;
          s0 = currentScale(el);
          d0 = Math.hypot(e.clientX - cx, e.clientY - cy) || 1;
        },
        move(e) {
          const d = Math.hypot(e.clientX - cx, e.clientY - cy);
          el.dataset.scale = clamp(s0 * (d / d0), MIN_SCALE, MAX_SCALE);
          applyTransform(el);
        },
        end() { sizeBoard(); persist(el); },
      },
    });
  }
}

// ---- toolbar: add items ----
document.getElementById("bar").addEventListener("click", e => {
  const add = e.target.dataset.add;
  if (add === "note") addNote();
  else if (add === "image") addPhoto();
  else if (add === "link") addLink();
});

// ---- boards + auth ----
const boardsNav = document.getElementById("boards");
const ownerControls = document.getElementById("owner-controls");

// the board switcher only exists for logged-in users; to a public visitor the
// page looks exactly as it did before (just the add buttons + home link).
function renderBoards(boards) {
  if (!authed) { boardsNav.innerHTML = ""; return; }
  boardsNav.innerHTML = boards.map(b => {
    const lock = b.visibility === "private" ? " 🔒" : "";
    const cls = b.slug === slug ? ' class="active"' : "";
    return `<a href="/scrapbook?board=${encodeURIComponent(b.slug)}"${cls}>${esc(b.title)}${lock}</a>`;
  }).join("");
}

function renderOwnerControls(boards) {
  if (!authed) { ownerControls.innerHTML = ""; return; }
  const current = boards.find(b => b.slug === slug);
  let html = '<button id="new-board">+ board</button>';
  if (current && !current.is_default) {
    const flip = current.visibility === "private" ? "make public" : "make private";
    html += ` <button id="toggle-vis">${flip}</button>`;
    if (current.visibility === "private") html += ' <button id="share-board">share link</button>';
    html += ' <button id="del-board">delete board</button>';
  }
  ownerControls.innerHTML = html;

  document.getElementById("new-board").onclick = newBoard;
  const tog = document.getElementById("toggle-vis");
  if (tog) tog.onclick = () => toggleVisibility(current);
  const share = document.getElementById("share-board");
  if (share) share.onclick = () => shareBoard(current);
  const del = document.getElementById("del-board");
  if (del) del.onclick = () => deleteBoard(current);
}

function growToFit(el) {
  const margin = 80;
  const b = board.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const right = r.right - b.left + margin;
  const bottom = r.bottom - b.top + margin;
  const curW = parseFloat(board.style.minWidth) || 0;
  const curH = parseFloat(board.style.minHeight) || 0;
  if (right > curW) board.style.minWidth = Math.max(right, window.innerWidth) + "px";
  if (bottom > curH) board.style.minHeight = Math.max(bottom, window.innerHeight) + "px";
}

// the shareable secret link for a private board: the password rides in the URL
// so friends just click it. We keep the key in memory only if it was used this
// session; otherwise the owner fills it into the placeholder.
function shareBoard(b) {
  const link = `${location.origin}/scrapbook?board=${encodeURIComponent(b.slug)}&key=${encodeURIComponent(unlockKey || "YOUR_PASSWORD")}`;
  if (navigator.clipboard && unlockKey) {
    navigator.clipboard.writeText(link).catch(() => {});
  }
  openModal({
    title: unlockKey ? "link copied — anyone with it can open this board" : "share link (swap in your password)",
    fields: [{ name: "link", label: "secret link", type: "text", value: link }],
    okLabel: "done",
  });
}

async function newBoard() {
  const r = await openModal({
    title: "new board",
    fields: [
      { name: "title", label: "name", type: "text", placeholder: "summer 2026…" },
      { name: "visibility", label: "who can see it", type: "select",
        options: [{ value: "private", label: "private (just us)" }, { value: "public", label: "public" }] },
    ],
    okLabel: "create",
  });
  if (!r || !r.title) return;
  let created;
  try {
    const res = await api("/api/boards", jsonBody("POST", { title: r.title, visibility: r.visibility }));
    created = await res.json();
  } catch { flash("couldn't create that board"); return; }
  location.href = `/scrapbook?board=${encodeURIComponent(created.slug)}`;
}

async function toggleVisibility(b) {
  const next = b.visibility === "private" ? "public" : "private";
  await api(`/api/boards/${encodeURIComponent(b.slug)}`, jsonBody("PATCH", { visibility: next }))
    .catch(() => {});
  location.reload();
}

async function deleteBoard(b) {
  if (!(await confirmModal(`delete "${b.title}" and everything on it?`, "delete"))) return;
  await api(`/api/boards/${encodeURIComponent(b.slug)}`, { method: "DELETE" }).catch(() => {});
  location.href = "/scrapbook";
}

// the key from the secret link, kept in memory so we can build share links.
let unlockKey = null;

// ---- init ----
(async function init() {
  unlockKey = await signInFromLink();

  // kick off the board items (the heaviest payload — images ride inline) right
  // away, in parallel with the auth/boards chrome. It only needs the login
  // cookie, which the ?key= exchange above has already set.
  loadBoard();

  const [who, boards] = await Promise.all([
    whoami(),
    fetch("/api/boards").then(r => r.json()).catch(() => []),
  ]);
  authed = who;
  renderBoards(boards);
  renderOwnerControls(boards);
  // logging out drops any private ?board= and lands on the public one
  renderAuthControl(document.getElementById("auth-control"), authed, "/scrapbook");
  // the bar's height is only known once its controls are in the DOM; reserve the
  // gutter now and re-fit the board around the new offset.
  reserveToolbarSpace();
  sizeBoard();
})();
