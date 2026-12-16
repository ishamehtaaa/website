# isha's house

ishamehta.ca: a home page with a guestbook, a scrapbook board anyone can pin notes, photos and links to, a bookshelf reading log, and a private page for splitting expenses with friends.

Next.js (App Router) + React + TypeScript, with SQLite through Drizzle. One server process, one database file.

## Running it

```sh
cp .env.example .env    # set SITE_PASSWORD
npm install
npm run dev             # http://localhost:3000
```

The database is created at `data/site.db` on first start.

| command | what it does |
| --- | --- |
| `npm run dev` | dev server with hot reload |
| `npm run typecheck` | TypeScript check |
| `npm run build` | production build (what CI and Docker run) |
| `npm run db:generate` | write a migration after changing `src/db/schema.ts` |
| `npm run backup` | copy the database to `data/backups/` |
| `npm run reset-count [n]` | set the visitor count |

## Logging in

**Log in** is at the bottom of the ☰ menu on every page. Use `SITE_PASSWORD`. A login lasts a year on that device.

On a phone, an app added to the home screen keeps its own cookies apart from Safari, so log in once from inside the app too: open the ☰ menu on the bookshelf and tap **log in**.

Logged in, you can:
- add, edit and delete bookshelf entries
- make and manage scrapbook boards
- delete guestbook notes

### The friend link

Set `FRIEND_KEY` and hand out `https://ishamehta.ca/friend/<FRIEND_KEY>`. It signs a friend in for a year without a password, on the main site, deals. and utils. alike. Add `?next=/flights` (or any path) to land them somewhere other than the home page. Friends can:
- use the utils
- look at the flight deals (not the settings)
- view **friends** scrapbook boards

They can't change anything. To cut everyone off, change `FRIEND_KEY` and redeploy.

## Scrapbook boards

The main board (`/scrapbook`) is public: anyone can add, move and remove things on it. Other boards live at `/scrapbook/<name>`:

- **public**: works like the main board.
- **friends**: anyone who came in through the friend link can look, but not change anything.
- **private**: only you can see it.

Friends and private boards both have **share link**, which makes a view-only link (`/share/…`) to that one board. **new link** turns the old link off, and **stop sharing** turns sharing off entirely.

Moving things:
- **mouse**: drag to move, drag the corner dot to resize, double-click to remove.
- **phone**: hold, then drag. Pinch or drag the corner dot to resize. Tap to select, which shows ×.
- **adding**: paste or drop a photo, link or text anywhere on the board. Keyboard shortcuts: `n` note, `p` photo, `l` link.

Phones keep their own layout: moving something on a phone doesn't move it on desktop, and the reverse is true too.

## Bookshelf

Paste a link into the title box to fill in the title, author and reading time. Type a book title to get matches from Open Library. Shortcuts:
- `n` add
- `Esc` close the form (your add is kept as a draft)
- `Cmd/Ctrl+Enter` save

The bookshelf installs as a home-screen app ("notes"). On Android, sharing a link to it opens a prefilled add.

## Utils

Tools for you and friends at `/utils`, also served at the root of `utils.ishamehta.ca`.

- **speed** (`/speed`): speeds a video up (or down) to any speed, or to a target length. It works entirely in the browser, so the video never leaves the device. It makes an MP4 Instagram accepts: H.264 at 30 fps, at most 1920 × 1080, a silent AAC track, upright, SDR. On iPhone, **save or share** opens the share sheet, where you can pick Save Video or Instagram.

## Money

`/money` is just for you (log in; friends never see it or its menu link). Add a bank or credit card statement with **+ statement**:
- **CSV** (or tab-separated) exports from any bank, with or without a header row. It guesses which column is the date, description and amount (or separate money out / in columns). Open **columns** in the dialog to fix a wrong guess. Check the preview's spent / in totals: if they look swapped, tick or untick **spending is negative in this file**.
- **PDF**, OFX and QFX statements can't be read.

The file is read in your browser; only its transactions are saved, each with its line from the statement (tap a transaction to see it). Adding a file again fills in that line for transactions added before lines were kept, splits and all. Statements can overlap: anything already added is skipped, so adding this month's export after last month's is safe. **statements** (at the top) lists them: **columns** picks again which columns make up a statement's descriptions (splits stay), and **remove** takes one out.

Tap a transaction to split it. Pick friends (or type a new name), then choose **split with me** (equal shares, you included), **all theirs**, or **custom** amounts. Each friend's card at the top shows what they still owe. Tap a card to see just their things, then **settle up** when they pay you back: tick what they paid for and pick their transfer from your statements, if it's there. Their report then shows what that transfer paid back. Tap the transfer to **unlink** it if you picked the wrong one. Friends here are only names, separate from the friend link.

**report** (on a friend's bar) copies a link to their own read-only page (`/owed/…`): what they owe you, for which charges, and what they've paid back. Each charge in it has its **statement record**, the line from your statement as the bank wrote it, minus account numbers, emails, ids, balances and your own notes and tags. It keeps itself up to date, so send it once. **new link** turns the old one off; **stop sharing** turns it off entirely.

**hide** (in a transaction) takes it out of your list and monthly totals, e.g. transfers between your own accounts. Hidden things live under the **hidden** tab, where you can unhide them. A hidden charge you split still shows in that friend's report and still counts toward what they owe.

## Layout

```
src/app/          pages, their components and stylesheets, and api/ routes
src/components/   shared UI: top bar, ☰ menu, dialogs, toast
src/server/       server-only logic: auth, validation, data access
src/db/           Drizzle schema and connection (runs migrations on start)
src/lib/          types and helpers shared by browser and server
drizzle/          SQL migrations
```

Every page starts with `<TopBar>` (☰, title, actions). Each page's stylesheet nests its rules inside the page's root class (`.home-page { … }`), so pages can't restyle each other. Shared tokens and components (buttons, tabs, chips, `.form` fields, `.check`) live in `src/app/globals.css`.

## Deploying

Pushing to `main` runs `.github/workflows/deploy.yml`, which does the following on the VM:
1. Pulls the change.
2. Rebuilds the `website` container with `docker compose up -d --build website`.
3. Waits for `/api/health`.

Pull requests run a typecheck and build first (`ci.yml`).

Deploys leave Caddy alone. To change it, edit the live Caddyfile on the VM (it sits beside the production `docker-compose.yml`), keep `Caddyfile` in this repo in step, then on the VM run:

```sh
docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile
docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile
```

`reload` applies the change without dropping connections. A new subdomain needs its DNS record pointing at the VM first, so Caddy can get its certificate.

The production compose file lives on the VM. The service needs:
- port 3000
- `DB_PATH=/data/site.db`
- `SITE_PASSWORD`
- `FRIEND_KEY` (optional: the friend link)
- a volume on `/data`

Migrations run automatically when the server starts.

Backups on the server:

```sh
docker compose exec website node scripts/backup.mjs
```
