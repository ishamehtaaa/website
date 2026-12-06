// ---- helpers (self-contained; the bookshelf shares no code with the scrapbook) ----
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// esc() blocks attribute-breaking but not scheme abuse: javascript: in an href
// runs on click. Anything not http(s) is defused.
const httpUrl = u => /^https?:\/\//i.test(u || "") ? u : "#";

// central fetch: rejects on non-2xx and logs, so silent failures stop being silent.
function api(url, opts) {
  return fetch(url, opts).then(r => {
    if (!r.ok) throw new Error(`${opts?.method || "GET"} ${url} → ${r.status}`);
    return r;
  }).catch(err => {
    console.error("[bookshelf]", err);
    throw err;
  });
}

let flashTimer;
function flash(msg) {
  let el = document.getElementById("flash");
  if (!el) {
    el = document.createElement("div");
    el.id = "flash";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

// escape text but turn bare http(s) URLs into links; newlines are preserved by the
// writeup's `white-space: pre-wrap`, so no <br> needed.
const URL_RE = /(https?:\/\/[^\s<]+)/g;
function richText(s) {
  s = String(s || "");
  let out = "", last = 0, m;
  URL_RE.lastIndex = 0;
  while ((m = URL_RE.exec(s))) {
    out += esc(s.slice(last, m.index));
    out += `<a href="${esc(m[0])}" target="_blank" rel="noopener">${esc(m[0])}</a>`;
    last = m.index + m[0].length;
  }
  return out + esc(s.slice(last));
}

// must mirror the allow-sets in server.js
const CATEGORIES = ["fiction", "nonfiction", "essay", "advice", "tech", "other"];
const MEDIA = ["book", "article", "essay", "blog post", "paper", "other"];

// ---- state ----
let entries = [];          // every entry, newest first from the server
let authed = false;
let openId = null;         // expanded (read) entry, or null
let editingId = null;      // entry whose panel is showing the edit form, or null
let adding = false;        // the add form is open at the top
let addSeed = null;        // prefill for the add form (share target / ?add= link / draft)
let armedDelete = null;    // id whose delete button is armed for the second click
let filter = null;         // null (everything) | 'favorites' | 'queue' | <category>

// ---- DOM ----
const shelf = document.getElementById("shelf");
const filtersEl = document.getElementById("filters");
const totalEl = document.getElementById("total");
const ownerAdd = document.getElementById("owner-add");
const authControl = document.getElementById("auth-control");

const isQueue = b => b.status === "queue";

// ---- view ----
function visible() {
  return entries.filter(b => {
    if (filter === "queue") return isQueue(b);
    if (filter === "favorites") return !!b.favorite;
    if (filter) return b.category === filter;
    return true;
  });
}

const byRecent = (a, b) => (b.created_at || "").localeCompare(a.created_at || "") || b.id - a.id;

// sqlite's datetime('now') is UTC without a zone marker
function fmtDate(s, withYear) {
  if (!s) return "";
  const d = new Date(s.replace(" ", "T") + "Z");
  if (isNaN(d)) return "";
  return d.toLocaleDateString(undefined, withYear
    ? { month: "short", day: "numeric", year: "numeric" }
    : { month: "short", day: "numeric", year: "2-digit" });
}

// ---- rendering ----
function tagChips(tags) {
  const list = String(tags || "").split(",").map(t => t.trim()).filter(Boolean);
  if (!list.length) return "";
  return `<div class="tags">${list.map(t => `<span class="tag">${esc(t)}</span>`).join("")}</div>`;
}

function chips(name, values, current) {
  return `<div class="chips" role="radiogroup">${values.map(v =>
    `<label class="chip"><input type="radio" name="${name}" value="${esc(v)}"${v === current ? " checked" : ""} /><span>${esc(v)}</span></label>`
  ).join("")}</div>`;
}

// the inline add/edit form. `b` is the entry being edited, or a seed/null to add.
// The essentials sit up top (thumb-reachable, few taps); everything else folds
// into "more" so adding from a phone is: paste or type → tap save.
function formHtml(b, isEdit) {
  b = b || {};
  const queued = isQueue(b);
  const love = b.love != null ? Number(b.love) : 0;
  const hasExtras = isEdit && (b.medium || b.reading_time || b.tags || b.url);
  return `<form class="bookform" data-id="${isEdit ? b.id : ""}" autocomplete="off">
    <div class="frow full seg" role="radiogroup" aria-label="status">
      <label><input type="radio" name="status" value="read"${queued ? "" : " checked"} /><span>read it</span></label>
      <label><input type="radio" name="status" value="queue"${queued ? " checked" : ""} /><span>on my list</span></label>
    </div>
    <div class="frow full">
      <label for="f-title">title or link</label>
      <input id="f-title" name="title" value="${esc(b.title)}" required maxlength="2000"
        placeholder="type a title, or paste a link" enterkeyhint="next" autocapitalize="sentences" />
      <ul class="suggest" hidden></ul>
      <span class="lookup-status hint" aria-live="polite"></span>
    </div>
    <div class="frow"><label for="f-author">author</label><input id="f-author" name="author" value="${esc(b.author)}" maxlength="120" placeholder="who made it?" autocapitalize="words" /></div>
    <div class="frow full"><label>category</label>${chips("category", CATEGORIES, b.category || "other")}</div>
    <div class="frow full love-row"${queued ? " hidden" : ""}>
      <label for="f-love">♥ score <output class="love-out">${love}</output></label>
      <input id="f-love" name="love" type="range" min="0" max="10" step="1" value="${love}" />
    </div>
    <div class="frow full check"><label><input name="favorite" type="checkbox"${b.favorite ? " checked" : ""} /> favorite ★</label></div>
    <div class="frow full"><label for="f-writeup">writeup</label><textarea id="f-writeup" name="writeup" maxlength="20000" placeholder="learnings, snippets, comments…">${esc(b.writeup)}</textarea></div>
    <details class="frow full more"${hasExtras ? " open" : ""}>
      <summary>more details</summary>
      <div class="more-grid">
        <div class="frow"><label for="f-url">link</label><input id="f-url" name="url" type="url" inputmode="url" value="${esc(b.url)}" maxlength="2000" placeholder="https://…" /></div>
        <div class="frow"><label for="f-medium">medium</label><select id="f-medium" name="medium"><option value="">—</option>${MEDIA.map(m =>
          `<option${m === b.medium ? " selected" : ""}>${esc(m)}</option>`).join("")}</select></div>
        <div class="frow"><label for="f-rt">reading time</label><input id="f-rt" name="reading_time" type="number" inputmode="numeric" min="1" value="${b.reading_time != null ? b.reading_time : ""}" placeholder="minutes" /></div>
        <div class="frow"><label for="f-tags">tags</label><input id="f-tags" name="tags" value="${esc(b.tags)}" maxlength="300" placeholder="comma, separated" /></div>
      </div>
    </details>
    <div class="form-actions">
      <button type="submit" class="primary">save</button>
      <button type="button" data-action="cancel">cancel</button>
    </div>
  </form>`;
}

function readPanel(b) {
  const queued = isQueue(b);
  const bits = [];
  bits.push(`<span class="k">${esc(b.category)}${b.medium ? " · " + esc(b.medium) : ""}</span>`);
  if (b.url) bits.push(`<a class="open" href="${esc(httpUrl(b.url))}" target="_blank" rel="noopener">open ↗</a>`);
  if (!queued) bits.push(`<span class="love">♥ ${b.love}</span>`);
  if (b.favorite) bits.push(`<span class="fav">★ favorite</span>`);
  if (b.reading_time) bits.push(`<span class="rt">${b.reading_time}m read</span>`);
  if (b.created_at) bits.push(`<span class="added">added ${esc(fmtDate(b.created_at, true))}</span>`);
  let actions = "";
  if (authed) {
    actions = `<div class="panel-actions">
      ${queued ? `<button data-action="markread" data-id="${b.id}" class="mark">✓ mark as read</button>` : ""}
      <button data-action="edit" data-id="${b.id}">edit</button>
      <button data-action="delete" data-id="${b.id}"${armedDelete === b.id ? ' class="armed"' : ""}>${armedDelete === b.id ? "remove?" : "delete"}</button>
    </div>`;
  }
  return `<div class="panel">
    <div class="panel-top">${bits.join("")}</div>
    ${tagChips(b.tags)}
    ${b.writeup ? `<div class="writeup">${richText(b.writeup)}</div>` : `<div class="writeup empty">no notes yet</div>`}
    ${actions}
  </div>`;
}

function rowHtml(b) {
  const open = b.id === openId;
  const queued = isQueue(b);
  const cls = ["entry", `cat-${esc(b.category)}`];
  if (open) cls.push("open");
  if (b.favorite) cls.push("fav");
  if (queued) cls.push("queue");
  const inner = b.id === editingId ? formHtml(b, true) : open ? readPanel(b) : "";
  const badge = queued
    ? `<span class="r-type todo">to read</span>`
    : `<span class="r-type">${esc(b.medium || b.category)}</span>`;
  return `<article class="${cls.join(" ")}" data-entry="${b.id}">
    <div class="row" data-action="toggle" data-id="${b.id}">
      <span class="r-date">${esc(fmtDate(b.created_at))}</span>
      <span class="r-name">
        <span class="marker" aria-hidden="true"></span>
        <span class="r-title">${esc(b.title)}</span>
        ${b.favorite ? `<span class="r-fav" aria-label="favorite">★</span>` : ""}
        ${b.author ? `<span class="r-by">${esc(b.author)}</span>` : ""}
      </span>
      ${badge}
      <span class="r-x" aria-hidden="true">+</span>
    </div>
    ${inner}
  </article>`;
}

function renderFilters() {
  const present = CATEGORIES.filter(c => entries.some(b => b.category === c));
  const list = ["favorites", "queue", ...present];
  const count = t => t === "favorites" ? entries.filter(b => b.favorite).length
    : t === "queue" ? entries.filter(isQueue).length
    : entries.filter(b => b.category === t).length;
  const label = t => t === "favorites" ? "★ favorites" : t === "queue" ? "on my list" : t;
  filtersEl.innerHTML = list.filter(t => count(t)).map(t =>
    `<button class="tab${t === filter ? " active" : ""}" data-filter="${esc(t)}">${esc(label(t))} <span class="cnt">${count(t)}</span></button>`
  ).join("") + (filter ? `<button class="clear" data-filter="">clear</button>` : "");
}

function render() {
  totalEl.textContent = `(${entries.length})`;
  renderFilters();

  const list = visible().sort(byRecent);
  let html = adding ? `<div class="addslot">${formHtml(addSeed, false)}</div>` : "";

  if (!list.length) {
    if (!adding) {
      const msg = filter === "queue" ? "nothing on the list yet."
        : entries.length ? "nothing matches." : "no notes yet.";
      html += `<p class="bare">${msg}</p>`;
    }
  } else {
    html += `<div class="listhead">
      <span class="lh-date">/ added</span>
      <span class="lh-name">/ name</span>
      <span class="lh-type">/ type</span>
      <span class="lh-x"></span>
    </div>`;
    html += `<div class="rows">${list.map(rowHtml).join("")}</div>`;
    html += `<p class="showing">${list.length} of ${entries.length} shown</p>`;
  }
  shelf.innerHTML = html;

  // owner-only controls. On phones the bar's "+ add" is joined by a floating
  // button in thumb reach, so adding never means scrolling back to the top.
  ownerAdd.innerHTML = authed ? `<button id="add-book">+ add</button>` : "";
  if (authed) document.getElementById("add-book").onclick = () => startAdd();
  authControl.innerHTML = authed ? `<button id="logout">log out</button>` : "";
  if (authed) document.getElementById("logout").onclick = logout;
  fab.hidden = !authed || adding;

  wireForms();
}

// ---- the add/edit form's live behaviour ----
const DRAFT_KEY = "bookshelf:draft";

function wireForms() {
  shelf.querySelectorAll(".bookform").forEach(form => {
    const isAdd = !form.dataset.id;
    const title = form.elements.title;
    const love = form.elements.love;
    const loveRow = form.querySelector(".love-row");
    const loveOut = form.querySelector(".love-out");

    love.addEventListener("input", () => { loveOut.textContent = love.value; });
    form.querySelectorAll("[name=status]").forEach(r => r.addEventListener("change", () => {
      loveRow.hidden = form.elements.status.value === "queue";
    }));

    // pasting a link into the title box moves it to the link field and fetches
    // the page's title/author; typing a title offers book matches
    title.addEventListener("input", () => {
      const v = title.value.trim();
      if (/^https?:\/\/\S+$/i.test(v)) {
        hideSuggest(form);
        form.elements.url.value = v;
        title.value = "";
        lookupLink(form, v);
      } else {
        suggestBooks(form, v);
      }
    });
    title.addEventListener("blur", () => setTimeout(() => hideSuggest(form), 150));

    // a half-typed entry survives the phone killing the tab while you hop
    // between apps to copy something
    if (isAdd) form.addEventListener("input", () => saveDraft(form));
  });
}

function gather(form) {
  const el = form.elements;
  return {
    title: el.title.value,
    author: el.author.value,
    url: el.url.value,
    category: el.category.value || "other",
    medium: el.medium.value,
    love: el.love.value,
    reading_time: el.reading_time.value,
    tags: el.tags.value,
    favorite: el.favorite.checked,
    status: el.status.value === "queue" ? "queue" : "read",
    writeup: el.writeup.value,
  };
}

function saveDraft(form) {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(gather(form))); } catch { }
}
function loadDraft() {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); } catch { return null; }
}
function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch { }
}

// fill only fields the owner hasn't already typed into
function fillEmpty(form, data) {
  for (const [k, v] of Object.entries(data)) {
    if (v == null || v === "") continue;
    const field = form.elements[k];
    if (field && !field.value) field.value = v;
  }
  saveDraft(form);
}

async function lookupLink(form, url) {
  const status = form.querySelector(".lookup-status");
  status.textContent = "looking that up…";
  try {
    const res = await api(`/api/bookshelf/lookup?url=${encodeURIComponent(url)}`);
    const data = await res.json();
    if (!form.isConnected) return;
    fillEmpty(form, data);
    status.textContent = data.title ? "" : "couldn't read that page — add a title";
  } catch {
    if (form.isConnected) status.textContent = "couldn't read that page — add a title";
  }
  if (form.isConnected && !form.elements.title.value) form.elements.title.focus();
}

// book search (Open Library, via our server): type a few letters, tap the match, and title +
// author + medium are filled in. Debounced, and stale answers are dropped.
let suggestTimer, suggestSeq = 0;
function suggestBooks(form, q) {
  clearTimeout(suggestTimer);
  if (q.length < 3) return hideSuggest(form);
  suggestTimer = setTimeout(async () => {
    const seq = ++suggestSeq;
    try {
      const r = await api(`/api/bookshelf/books?q=${encodeURIComponent(q)}`);
      const docs = await r.json();
      if (seq !== suggestSeq || !form.isConnected) return;
      const ul = form.querySelector(".suggest");
      if (!docs.length) return hideSuggest(form);
      ul.innerHTML = docs.map(d => {
        const author = d.author || "";
        return `<li><button type="button" data-title="${esc(d.title)}" data-author="${esc(author)}">
          <span class="s-title">${esc(d.title)}</span>${author ? `<span class="s-by">${esc(author)}</span>` : ""}
        </button></li>`;
      }).join("");
      ul.hidden = false;
      ul.onpointerdown = e => e.preventDefault(); // keep focus (and the keyboard) up
      ul.onclick = e => {
        const btn = e.target.closest("button");
        if (!btn) return;
        form.elements.title.value = btn.dataset.title;
        if (btn.dataset.author) form.elements.author.value = btn.dataset.author;
        if (!form.elements.medium.value) form.elements.medium.value = "book";
        hideSuggest(form);
        saveDraft(form);
        form.elements.author.focus();
      };
    } catch { hideSuggest(form); }
  }, 300);
}
function hideSuggest(form) {
  const ul = form.querySelector(".suggest");
  if (ul) { ul.hidden = true; ul.innerHTML = ""; }
}

// ---- actions ----
function startAdd(seed) {
  adding = true;
  addSeed = seed || loadDraft();
  openId = editingId = armedDelete = null;
  render();
  const form = shelf.querySelector(".addslot .bookform");
  form.scrollIntoView({ block: "start", behavior: "smooth" });
  const t = form.elements.title;
  if (!t.value) t.focus({ preventScroll: true });
  if (seed && seed.url && !seed.title) lookupLink(form, seed.url);
}

async function save(form) {
  const payload = gather(form);
  if (!payload.title.trim()) {
    // a bare link is still a valid entry — use it as the title
    if (payload.url.trim()) payload.title = payload.url.trim();
    else { form.elements.title.focus(); return; }
  }
  const id = form.dataset.id;
  const btn = form.querySelector("button[type=submit]");
  btn.disabled = true;
  try {
    const res = await api(id ? `/api/bookshelf/${id}` : "/api/bookshelf", {
      method: id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const row = await res.json();
    if (id) {
      entries = entries.map(b => (b.id === row.id ? row : b));
      editingId = null;
      openId = row.id;
    } else {
      entries.unshift(row);
      adding = false;
      addSeed = null;
      clearDraft();
      openId = null;
      // make sure the new entry is actually visible
      if (filter && !visible().some(b => b.id === row.id)) filter = null;
      flash(row.status === "queue" ? "added to your list" : "added");
    }
    render();
  } catch {
    btn.disabled = false;
    flash("that didn't save — check your connection and try again");
  }
}

async function remove(id) {
  try {
    await api(`/api/bookshelf/${id}`, { method: "DELETE" });
    entries = entries.filter(b => b.id !== id);
    if (openId === id) openId = null;
    armedDelete = null;
    render();
  } catch { flash("couldn't delete that"); }
}

async function markRead(id) {
  try {
    const res = await api(`/api/bookshelf/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "read" }),
    });
    const row = await res.json();
    entries = entries.map(b => (b.id === row.id ? row : b));
    // straight into edit, so the score and notes can go in right away
    editingId = row.id;
    openId = row.id;
    render();
  } catch { flash("couldn't update that"); }
}

// ---- events ----
shelf.addEventListener("click", e => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id ? Number(el.dataset.id) : null;

  if (action === "toggle") {
    if (editingId === id) return;
    openId = openId === id ? null : id;
    editingId = null;
    armedDelete = null;
    render();
  } else if (action === "edit") {
    adding = false; // one form at a time (an add in progress is kept as a draft)
    editingId = id;
    armedDelete = null;
    render();
  } else if (action === "delete") {
    if (armedDelete === id) remove(id);
    else { armedDelete = id; render(); }
  } else if (action === "markread") {
    markRead(id);
  } else if (action === "cancel") {
    if (adding && el.closest(".addslot")) clearDraft();
    adding = false;
    addSeed = null;
    editingId = null;
    render();
  }
});

shelf.addEventListener("submit", e => {
  if (e.target.classList.contains("bookform")) { e.preventDefault(); save(e.target); }
});

filtersEl.addEventListener("click", e => {
  const b = e.target.closest("[data-filter]");
  if (!b) return;
  filter = b.dataset.filter || null;
  armedDelete = null;
  render();
});

const fab = document.createElement("button");
fab.id = "fab";
fab.type = "button";
fab.setAttribute("aria-label", "add to the bookshelf");
fab.textContent = "+";
fab.hidden = true;
fab.onclick = () => startAdd();
document.body.appendChild(fab);

async function logout() {
  await api("/api/logout", { method: "POST" }).catch(() => { });
  location.href = "/bookshelf";
}

// ---- init ----
(async function init() {
  const params = new URLSearchParams(location.search);
  const key = params.get("key");
  if (key) {
    // exchange the key for a session cookie, then scrub it from the address bar
    await api("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: key }),
    }).catch(() => { });
  }

  // a prefilled add: /bookshelf?add&url=…&title=… — what the Android share
  // sheet (manifest share_target) and an iOS Shortcut both open. Shared text
  // often carries the link inside it, so dig one out.
  let seed = null;
  if (params.has("add") || params.has("url") || params.has("text")) {
    const text = params.get("text") || "";
    const url = params.get("url") || (text.match(/https?:\/\/\S+/) || [])[0] || "";
    let title = params.get("title") || "";
    if (/^https?:\/\//i.test(title)) title = "";
    seed = { url, title, author: params.get("author") || "", status: params.get("status") === "queue" ? "queue" : "read" };
  }

  for (const k of ["key", "add", "url", "title", "text", "author", "status"]) params.delete(k);
  const qs = params.toString();
  history.replaceState(null, "", location.pathname + (qs ? `?${qs}` : ""));

  const [rows, who] = await Promise.all([
    fetch("/api/bookshelf").then(r => r.json()).catch(() => []),
    fetch("/api/whoami").then(r => r.json()).catch(() => ({ authed: false })),
  ]);
  entries = Array.isArray(rows) ? rows : [];
  authed = !!who.authed;
  render();
  if (seed) {
    if (authed) startAdd(seed);
    else flash("log in first (open your ?key= link once), then share again");
  }
})();
