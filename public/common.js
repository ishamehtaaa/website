// ---- shared by every page: escaping, fetch, a status toast, and sign-in ----
// loaded before each page's own script, so these are plain globals.

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// esc() blocks attribute-breaking but not scheme abuse: javascript: in an href
// runs on click. Anything not http(s) is defused.
const httpUrl = u => /^https?:\/\//i.test(u || "") ? u : "#";

// options for a JSON request: fetch(url, jsonBody("POST", {...}))
const jsonBody = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// central fetch: rejects on non-2xx and logs, so silent failures stop being silent.
function api(url, opts) {
  return fetch(url, opts).then(r => {
    if (!r.ok) throw new Error(`${opts?.method || "GET"} ${url} → ${r.status}`);
    return r;
  }).catch(err => {
    console.error("[site]", err);
    throw err;
  });
}

// a short message at the bottom of the screen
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

// a ?key=… link signs you in: trade the key for a session cookie, then scrub it
// from the address bar so the password doesn't linger there. Returns the key
// (the scrapbook reuses it to build share links), or null.
async function signInFromLink() {
  const params = new URLSearchParams(location.search);
  const key = params.get("key");
  if (!key) return null;
  await api("/api/login", jsonBody("POST", { password: key })).catch(() => {});
  params.delete("key");
  const qs = params.toString();
  history.replaceState(null, "", location.pathname + (qs ? `?${qs}` : "") + location.hash);
  return key;
}

const whoami = () =>
  fetch("/api/whoami").then(r => r.json()).then(d => !!d.authed).catch(() => false);

async function logout(to = location.pathname) {
  await api("/api/logout", { method: "POST" }).catch(() => {});
  location.href = to;
}

// fill a page's auth slot: "log out" when signed in, nothing otherwise (the
// sign-in page lives at /login and isn't advertised to visitors)
function renderAuthControl(el, authed, after) {
  if (!el) return;
  el.innerHTML = authed ? '<button type="button" class="logout">log out</button>' : "";
  if (authed) el.querySelector(".logout").onclick = () => logout(after);
}

// true when a keypress belongs to a text field rather than a page shortcut
const typingIn = e =>
  e.target.closest?.("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open]");
