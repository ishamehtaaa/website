// ---- visitor counter ----
function loadCounter() {
  const el = document.getElementById("count");
  const seen = localStorage.getItem("counted");
  fetch(seen ? "/api/count/peek" : "/api/count")
    .then(r => r.json())
    .then(d => {
      const n = d.count;
      el.textContent = `${n.toLocaleString()} ${n === 1 ? "visitor" : "visitors"}`;
      localStorage.setItem("counted", "1");
    })
    .catch(() => { el.textContent = "?"; });
}

// ---- guestbook ----
const form = document.getElementById("gb-form");
const nameEl = document.getElementById("gb-name");
const messageEl = document.getElementById("gb-message");
const status = document.getElementById("gb-status");
const entriesEl = document.getElementById("gb-entries");
const NAME_KEY = "guestbook:name";
let authed = false;

function loadGuestbook() {
  fetch("/api/guestbook")
    .then(r => r.json())
    .then(rows => {
      entriesEl.innerHTML = rows.map(r => `
        <li>
          <strong>${esc(r.name)}</strong>
          <span>${new Date(r.created_at.replace(" ", "T") + "Z").toLocaleDateString()}</span>
          ${authed ? `<button type="button" class="gb-del" data-id="${r.id}" aria-label="delete this entry">×</button>` : ""}
          <p>${esc(r.message)}</p>
        </li>
      `).join("");
    })
    .catch(() => { status.textContent = "couldn't load the guestbook"; });
}

async function signGuestbook() {
  const name = nameEl.value.trim();
  const message = messageEl.value.trim();
  if (!name) { status.textContent = "add your name"; nameEl.focus(); return; }
  if (!message) { status.textContent = "write a note"; messageEl.focus(); return; }
  status.textContent = "signing...";

  try {
    const r = await fetch("/api/guestbook", jsonBody("POST", { name, message }));
    const d = await r.json();
    if (!d.ok) { status.textContent = d.error || "something went wrong"; return; }
    // remember who you are for next time; only the note clears
    localStorage.setItem(NAME_KEY, name);
    messageEl.value = "";
    status.textContent = "thanks for signing!";
    loadGuestbook();
  } catch {
    status.textContent = "couldn't sign, try again";
  }
}

form.addEventListener("submit", e => { e.preventDefault(); signGuestbook(); });
// Enter in the name hops to the note; Cmd/Ctrl+Enter in the note signs
nameEl.addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); messageEl.focus(); }
});
messageEl.addEventListener("keydown", e => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); signGuestbook(); }
});

// owner only: remove spam (two clicks, so a stray tap can't delete)
entriesEl.addEventListener("click", async e => {
  const btn = e.target.closest(".gb-del");
  if (!btn) return;
  if (!btn.classList.contains("armed")) {
    btn.classList.add("armed");
    btn.textContent = "delete?";
    return;
  }
  try {
    await api(`/api/guestbook/${btn.dataset.id}`, { method: "DELETE" });
    loadGuestbook();
  } catch {
    status.textContent = "couldn't delete that";
  }
});

// ---- init ----
nameEl.value = localStorage.getItem(NAME_KEY) || "";
loadCounter();
(async () => {
  await signInFromLink();
  authed = await whoami();
  renderAuthControl(document.getElementById("auth-control"), authed, "/");
  loadGuestbook();
})();
