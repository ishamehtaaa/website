# isha's house

ishamehta.ca: a home page with a guestbook, a scrapbook board anyone can pin notes, photos and links to, a bookshelf reading log, thoughts (a blog), projects, and a private page for splitting expenses with friends.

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
| `npm run backup` | copy the database to `data/backups/`, then restore the copy and check it |
| `npm run reset-count [n]` | set the visitor count |

## Logging in

**Log in** is at the bottom of the ☰ menu on every page. Use `SITE_PASSWORD`. A login lasts a year on that device, and covers every address at once: ishamehta.ca, deals., utils. and wiki.

Wrong guesses run out: 10 tries in 5 minutes from one address (or one IPv6 /64), and 50 from everyone together. If someone is using up those 50, you can't log in on a new device until they stop. Devices already logged in aren't affected.

On a phone, an app added to the home screen keeps its own cookies apart from Safari, so log in once from inside the app too: open the ☰ menu on the bookshelf and tap **log in**.

Logged in, you can:
- add, edit and delete bookshelf entries
- make and manage scrapbook boards
- delete guestbook notes
- write, edit and delete thoughts and projects
- run the wiki rewriter, use money, and change what homes looks for

### The friend link

Set `FRIEND_KEY` and hand out `https://ishamehta.ca/friend/<FRIEND_KEY>`. It signs a friend in for a year without a password, on the main site, deals. and utils. alike. Add `?next=/flights` (or any path) to land them somewhere other than the home page. Friends can:
- use the utils
- look at the flight deals, recipes, homes and the wiki (not their settings, and they can't run the wiki's tools, which cost money)
- view **friends** scrapbook boards

**friend link** at the top of a page shares the link to that page, with whatever search or filters are on: the share sheet on a phone, copied on a computer. Only you see it, and it isn't on money, reports, drafts, archived recipes or private boards, which friends can't open. Anyone with a link from it can open everything friends can.

The only things they can change are **been there** on a home, and the places people need to get to on the homes page. They see who goes where and how long it takes, but not the addresses. To cut everyone off, change `FRIEND_KEY` and redeploy.

## Scrapbook boards

The main board (`/scrapbook`) is public: anyone can add, move and remove things on it. Other boards live at `/scrapbook/<name>`:

- **public**: works like the main board.
- **friends**: anyone who came in through the friend link can look, but not change anything.
- **private**: only you can see it.

Friends and private boards both have **share link**, which makes a view-only link (`/share/…`) to that one board. **new link** turns the old link off, and **stop sharing** turns sharing off entirely.

To switch the board at `/scrapbook`, open another public board and choose **board ⋯ → make main**. The old board stays public at its own address. The original board's address is `/scrapbook/main`.

Pick, paste or drop photos to preview them one at a time. Choose **crop** and drag a corner or use its arrow keys. **rotate** turns the photo a quarter turn. Only the finished picture is uploaded. To crop it later, choose **edit → crop**. **reset** restores the uploaded picture. A public photo may already be cached or saved by visitors.

Moving things:
- **mouse**: drag to move, drag the corner dot to resize.
- **phone**: hold, then drag. Pinch or drag the corner dot to resize. Twist with two fingers to turn it.
- **rotation**: drag ↻ to tilt an item or press it to straighten. With the button focused, use the left and right arrows for one-degree changes.
- **removing**: hover (or tap) for the ×. **undo** shows for a few seconds. After that it's in the trash.
- **undo and redo**: the buttons by **photo**, or `⌘Z` and `⇧⌘Z`, for anything moved, resized, turned or removed since the page opened.
- **editing** (only me): hover or tap for **edit**, or double-click. It changes a note's words, a link or a caption.
- **keyboard**: tab to something, then arrows move it, `Enter` edits and `Delete` removes.
- **adding**: paste or drop a photo, link or text anywhere on the board. Keyboard shortcuts: `n` note, `p` photo, `l` link.

Log in and open **board ⋯** then **trash** to see what's been removed from a board, by anyone, and put it back where it was, one thing at a time or all at once. Things stay there until you **empty trash**.

Visitors have limits, and you don't. In 10 minutes, one address can add 30 things, move things 300 times and remove 10. Once the scrapbook holds 500 MB (every board and the trash together, set by `SCRAPBOOK_MAX_MB`), only you can add to it, so make room by emptying the trash.

Phones keep their own layout: moving something on a phone doesn't move it on desktop, and the reverse is true too.

## Bookshelf

Paste a link into the title box to fill in the title, author and reading time. Type a book title to get matches from Open Library. Shortcuts:
- `n` add
- `Esc` close the form (your add is kept as a draft, an edit asks first)
- `Cmd/Ctrl+Enter` save

Press a tag to see everything with it.

The bookshelf installs as a home-screen app ("notes"). On Android, sharing a link to it opens a prefilled add.

## Thoughts

`/thoughts` is a blog: anyone can read it. Logged in, **+ write** starts a new one, and **edit** on a thought changes or deletes it.

- **link**: the address (`/thoughts/<link>`). It follows the title until you change it yourself. Changing it later breaks old links to that thought.
- **+ pictures**: up to 20 pictures, shown above the thought (the first is the thumbnail in the list). Pick several at once, paste (`Cmd/Ctrl+V`) or drop them anywhere in the editor. **←** moves one earlier and **×** takes it off on the next save. They're shrunk to 1600px and upload as you add them. Ones you never save are thrown away after a week. A draft's pictures are private too.
- **+ update**, on the thought's own page: add to it later. Each update has its own words and pictures and is stamped with the date and time, newest first. A thought with a new update moves back to the top of the list.
- **published**: unticked, it's a draft only you can see (it shows in your list marked *draft*, with when you last edited it). Publishing stamps the date and time, and edits keep it. Unpublishing and publishing again stamps a new one.
- **preview** shows how it'll look. `Cmd/Ctrl+Enter` saves.

Writing is plain text with a little markdown:

| write | get |
| --- | --- |
| `# `, `## `, `### ` | headings |
| `**bold**`, `*italic*`, `` `code` `` | bold, italic, code |
| `[words](https://…)`, or a bare `https://…` | a link |
| `- item` or `1. item` | a list |
| `> quote` | a quote |
| ```` ``` ```` on lines around text | a code block |
| `---` | a divider |
| `![description](https://…)` on its own line | an image (hosted elsewhere) |

A blank line starts a new paragraph. A single line break stays a line break.

## Projects

`/projects` is for research, personal projects and experiments, for different readers than `/thoughts`: neither section shows or mentions the other, and each has its own links. Writing one (**+ project**) works like a thought, plus a **status** (ongoing, paused, done) and an optional **link** out (repo, demo, paper). A post can't move between the two.

They share their code: the pages and editor are in `src/features/posts/components`, and `src/features/posts/server/posts.ts` keeps both in one table. The words that differ are in `POST_PLACES` (`src/lib/types.ts`).

## Recipes

The owner and anyone signed in through the friend link can open `/recipes` from the menu. The one search box looks at names and ingredients as you type: `lemon garlic` finds recipes with both. An ingredient of two words (`olive oil`) counts as one thing, and commas separate things outright. **share** on a recipe hands out a link straight to it. Yours is the friend link, so it lets them in. A friend's is the plain address.

The owner can use **Archive recipe** to hide a recipe from the collection and its search results. Open **View archive** to search archived recipes or restore one. Drive imports preserve the archive status of recipes already on the site. Archived recipes are visible only to the owner.

**Edit recipe** lets you correct the title, base servings, ingredients, and directions. Type a new ingredient as one line (`2 cups flour, sifted`) and it's split into its parts. Tap an ingredient to change them. Drag a line by its grip to move it, or focus the grip and use the arrow keys. Enter an amount as a decimal, fraction, mixed number, or range. Choose a standard unit and use the plain name for search. What the recipe says can retain details such as “finely chopped” or a particular type of olive oil. When base servings are set, the recipe page can scale measured ingredients. Amounts without a numeric value, oven settings, and amounts written in the directions are left as written.

**Manage ingredients** renames or combines commonly used ingredient names across all recipes. Previous names remain aliases for filters and new imports. A change to a single recipe can also select an existing ingredient name without changing other recipes.

The site uses its existing SQLite database. Recipes are keyed by Instagram post ID. Each ingredient row links to the shared ingredient list and stores its position, cooking description, numeric amount or range, and unit separately. Imports infer some amounts and names, add new post IDs, and preserve existing edits. Ambiguous quantities remain in the ingredient text. Raw captions and posts awaiting review stay with the extractor.

With the Instagram recipe project beside this checkout, import the cleaned collection or process a dated Drive export directly:

```sh
node scripts/import-recipes.mjs ../instagram/output
python3 scripts/import-instagram-drive.py meta-2026-Dec-15-16-02-46
```

The Drive command uses the local `instagram:` rclone remote and runs on the Mac that has authorized it. It downloads each saved-post JSON in the folder to a temporary directory, generates Markdown there, and imports each batch into the local website database. The same import can run again safely. Run `node scripts/import-recipes.mjs --backfill` to populate measurements on previously imported recipes without reimporting them.

The production website has a separate SQLite database. To sync from the Mac now, run:

```sh
python3 scripts/import-instagram-drive.py --sync
```

The full sync finds new or changed saved-post exports on the `instagram:` Drive remote, processes them locally, and sends the resulting recipe records to the `website` container over the `server` SSH alias. Existing website recipes and edits are preserved. Drive credentials, raw captions, the local database, and posts awaiting review stay on the Mac.

The Mac's `ca.ishamehta.instagram-recipes-sync` LaunchAgent calls the same command with `--weekly`. It runs on Tuesdays at 7 p.m. in Vancouver. If the Mac is asleep then, it runs on wake. Logging in also catches up a missed or failed run. To retry sooner, run the `--sync` command above. The activity log is `data/instagram-sync.log` and posts that need review are in `data/instagram-reviews/`.

## Utils

Tools for you and friends at `/utils`, also served at the root of `utils.ishamehta.ca`.

- **speed** (`/speed`): speeds a video up (or down) to any speed, or to a target length. It works entirely in the browser, so the video never leaves the device. It makes an MP4 Instagram accepts: H.264 at 30 fps, at most 1920 × 1080, a silent AAC track, upright, SDR. On iPhone, **save or share** opens the share sheet, where you can pick Save Video or Instagram.

## Money

`/money` is just for you (log in first, friends never see it or its menu link). Add a bank or credit card statement with **+ statement**:
- **CSV** (or tab-separated) exports from any bank, with or without a header row. It guesses which column is the date, description and amount (or separate money out / in columns). Open **columns** in the dialog to fix a wrong guess. Check the preview's spent / in totals: if they look swapped, tick or untick **spending is negative in this file**.
- **PDF**, OFX and QFX statements can't be read.

The file is read in your browser. Only its transactions are saved, each with its line from the statement (tap a transaction to see it). Adding a file again fills in that line for transactions added before lines were kept, splits and all. Statements can overlap: anything already added is skipped, so adding this month's export after last month's is safe. **statements** (at the top) lists them: **columns** picks again which columns make up a statement's descriptions (splits stay), and **remove** takes one out.

Tap a transaction to split it. Pick friends (or type a new name), then choose **split with me** (equal shares, you included), **all theirs**, or **custom** amounts. Each friend's card at the top shows what they still owe. Tap a card to see just their things or **rename** them, then **settle up** when they pay you back: tick what they paid for and pick their transfer from your statements, if it's there. Their report then shows what that transfer paid back. Tap the transfer to **unlink** it if you picked the wrong one. Friends here are only names, separate from the friend link.

**split several** splits a whole trip at once: tick the transactions (or search, then **pick all found**), then **split** them all the same way. Things already split are left alone.

**share report** (on a friend's bar) gives you a link to their own read-only page (`/owed/…`): what they owe you, for which charges, and what they've paid back. Each charge in it has its **statement record**, the line from your statement as the bank wrote it, minus account numbers, emails, ids, balances and your own notes and tags. It keeps itself up to date, so send it once. **new link** turns the old one off, and **stop sharing** turns it off entirely.

**hide** (in a transaction) takes it out of your list and monthly totals, e.g. transfers between your own accounts. Hidden things live under the **hidden** tab, where you can unhide them. A hidden charge you split still shows in that friend's report and still counts toward what they owe.

## Homes

`/homes` is for you and friends: homes to rent around Vancouver that fit what you're after, the best picks first. Where, rent, rooms, move-in day and extras are set on the page itself, and saved as searches. `/homes/settings` is for what counts in every search: things you don't want, words to hide, how many photos, the rental sheet, what makes a best pick and how many, which sites, and how often to check (every 15 minutes at the most).

The server checks Craigslist, Zumper and Kijiji by itself (`src/features/homes/server/homes.ts`, started by `src/instrumentation.ts`). Zumper covers PadMapper too, since they show the same listings. New listings that fit are opened once each, with a pause between pages: up to 30 from Craigslist a check, and 6 each from the other two. The **best** tab holds 10 homes. Each gets a tick for rent a tenth or more under the usual for its bedrooms, for being in the closest third (the shortest trips, once there are places to get to), for being in the biggest third, and for two or more of laundry, parking and ac (`comparer` in `src/features/homes/lib/match.ts`). Most ticks come first, then the cheapest. The page draws them (`facts.tsx`): what earned a tick is filled in, an arrow is how far the rent is from the usual, and the calendar is the move-in date. With filters on, it's the best 10 of what matches.

- The top of the page is one sea. What's being looked for floats on it (`afloat.tsx`): a bed, a bathtub, the turtle for how far, a calendar buoy for move-in and a crate of extras, each with what it's set to underneath. Pressing one opens its controls. The turtle's take a Google Maps link too, for a spot that isn't in the list. A phone opens them from the bottom of the screen. Move-in is a latest day, and picks homes by when they're free too: now, a month (as many as you like), or no date given.
- Under the searches is who needs to get where: a name, what it is, an address or Google Maps link, and whether they go by transit, bike or on foot. Each home then shows how long it takes each person, and an open one shows all three ways, which buses, and a link to check it against Google. Homes can be sorted by trips or kept to a longest trip (the turtle). What counts is whoever has the longest one.
- Trips are worked out on the server with no outside service (`server/trips.ts`). Walking and biking follow a street map made from OpenStreetMap (`maps/streets.bin.gz`, remade by hand with `scripts/homes-streets.mjs`). Transit follows TransLink's timetable for a weekday, to arrive between 8 and 10, counting the walk, the wait and the changes. A new timetable is fetched every week and kept beside the database. If that fails, the last one stays, and `maps/timetable.bin.gz` is there for when there's none.
- Rent is the shore beside it (`shore.tsx`): a house for each home, stacked by rent, with a boat at the lowest and highest. Drag a boat to change it, or press a house to open it.
- **save** keeps a home under **saved** whatever happens, even once it's no longer listed. **hide** puts it under **hidden**, which friends don't see. **been there** stamps a home someone's been to see and lists it under **been**. It's one shared stamp: you and friends can all put it on or take it off, and it keeps the home there like **save** does.
- **best**, **all** and the map only show homes that fit the search, wherever they came from. **sheet**, **saved** and **been** keep theirs even when they don't fit.
- **share** on an open home hands out a link straight to it. Yours is the friend link, so it lets them in. A friend's is the plain address, for people who are already in.
- Each home says which neighbourhood it's in, worked out from its spot on the map (Vancouver's own boundaries, `src/features/homes/lib/areas.json`), since postings often only say "Vancouver". A phone switches between the list and the map, and shows just the basics on each home. Wider screens show it all. Its tiles come from OpenStreetMap.
- Pressing a home opens it over the list: every photo, what the posting says, and links to it. The tab, sort, filters and open home are in the address (`src/features/homes/lib/view.ts`), so back and refresh keep your place.
- Changing the search (bedrooms, bathrooms, rent, distance, place, latest move-in) changes it for whoever is looking, friends too. It lives in the address and on that device, so the saved search stays as it was. **undo changes** goes back to it. A search wider than the saved ones is added to the checks for 3 days after someone last had it open.
- The flags at the top (`kept.tsx`) are the saved searches, up to 8, extras and other filters included. **+ new search** starts one as a copy of the one you're on. Once you change something, **save to** that search keeps it, and **save as a new search** leaves the old one alone. **edit** renames or removes one, and there's always at least one. Friends can switch between them, but only you can change them. Every check looks for all of them. The page opens on the one you had open last on that device, or the first.
- The rental sheet (a Google Sheet, its link set in settings) adds its homes to the page, under **sheet**, with everything its row says. The server reads it every 5 minutes and never writes to it (`src/features/homes/lib/sheet.ts`). It has to be shared with anyone who has the link. Columns are found by their headings, and rows whose status is rejected, passed or unavailable only show under **sheet**. A row joins the posting it links to when the finder has it too. Addresses are looked up once each with the BC government's address finder, and one it can't place sits roughly in its neighbourhood.
- A home from the sheet shows its status on its card, like **To contact Rick**. Pressing it opens the ways to get in touch: call, text, email, or a message to copy and paste on the posting. An open home has the same, and crossed off ones have neither. A posting with a number or email in its words gets the same, under **contact**. Craigslist hides some behind "show contact info", which only works on its own page, so that links there. The site never sends anything itself (`src/features/homes/lib/contact.ts`).
- The same home posted twice shows once, with a link to each posting. It's told by its rent and spot, or by a photo in common (`src/features/homes/server/home-photos.ts`).
- A move-in date missing from the posting's form is read from its words, and homes that say they're only short term are left out (`src/features/homes/lib/words.ts`). Zumper and Kijiji cut their descriptions short in their results, so one can slip through until its own page has been read.
- Every posting is read by rule (`lib/reading.ts`): what kind of place it is, utilities, laundry, parking, pets, furniture, lease and who it's for, each with the words it came from. It also points out things to check, like a den counted as a bedroom, a rent that doesn't match, a deposit over what BC allows, or the same photos on another home. What it leaves out goes into the first message as questions.
- Claude comes last (`server/ask.ts`), and only for what a posting brings up without the rules being able to tell. It has to pick from set answers and quote the posting, the quote is checked, and the page marks it. It can't hide a home. At most `HOMES_READS_PER_DAY` postings a day (40), and without `ANTHROPIC_API_KEY` those just say they aren't clear.
- A site that turns the server away is left alone for 6 hours, and the page says so. If a site changes its pages, the page says that too: fix its reader in `src/features/homes/lib/read.ts`.

It doesn't run by itself in `npm run dev` (use **check now**). `HOMES_AUTO=off` stops it anywhere.

## Wiki

`/wiki` (also the root of `wiki.ishamehta.ca`) is just for you: it rewrites AI-written or promotional prose on Wikipedia, and checks citations. Paste a section or a whole page from Wikipedia's source editor and **check** it. You get an AI score, a line under each flagged phrase and a line beside each paragraph that reads like AI. Then **rewrite**: paragraphs that are AI get cut right down or removed (a cut, then a critic review), and the rest keep every word but for sentences that aren't neutral. Then **copy markup** gives you something to paste straight back. Every rewrite is paid for with `ANTHROPIC_API_KEY`, which is why only you can use it.

Claude never sees the markup (`src/features/wiki/lib/rewrite/markup.ts`). Refs go to it as `[1]`, `[2]`, links as plain words, and the server puts the originals back. Headings, infoboxes, tables, images, lists and block quotes aren't sent or changed. The page then lists the names, numbers, refs and links the rewrite left out. The last article and its rewrite are kept in the browser, so a refresh doesn't lose them.

The detector is `wikidetect`, a Python package in `wikidetect/` (its own README covers scoring, sweeps, the corpus and training). It runs as its own service, at `WIKIDETECT_URL`. Locally, run `cd wikidetect && uv run wikidetect serve`. Without it, the page still highlights and rewrites, but gives no verdict.

What "neutral" means lives in `src/features/wiki/lib/rewrite/`: `rules.ts` (the prompts), `pipeline.ts` (the two passes), `stance.json` (the phrasing the evals forbid, display only, never in the prompt) and `exemplars.json` (human-written Wikipedia prose embedded in the prompt as a style target, regenerated by `wikidetect exemplars`).

The **sources** tab checks citations. Give it a Wikipedia title or link, pasted markup, or a document (`.docx`, `.pdf` or `.txt`). It finds each cited claim (`src/features/wiki/lib/check/claims.ts`), opens the source (`open.ts`: the link, then an archived copy, then a paper's free text), and asks Claude whether the source backs the claim (`judge.ts`). Any doubt gets a second, longer look, and the kinder answer wins (`check.ts`). A quote is only shown once it has been found in the source. A source that didn't open, or only partly, never makes a claim look false. It reads 60 claims at a time, so one press can't spend much, and it never edits an article. Links that don't open are looked up on web.archive.org.

```sh
npm run wikicheck:evals -- cases.jsonl    # claims whose answer is known (needs ANTHROPIC_API_KEY)
```

Evals run every case in `src/features/wiki/lib/rewrite/evals/cases/` through the same pipeline the site uses and check the output: no stance phrasing left, short enough, refs and tables intact, and text a person wrote left word for word. Outputs are cached by a hash of the model, prompts and input (in `data/wiki-evals/`), so changing an assertion costs nothing and changing a prompt re-runs.

```sh
npm run wiki:evals                 # all cases (needs ANTHROPIC_API_KEY in .env)
npm run wiki:evals -- drama        # cases whose name matches
npm run wiki:evals -- --failed     # only the last run's failures
npm run wiki:evals -- --fresh      # skip the cache
npm run wiki:promote -- --sweep=wikidetect/artifacts/sweeps/<slug>.jsonl --title="Article"
```

`wiki:promote` turns an article found by a `wikidetect sweep` into a new case: fill in its `mustKeep` facts and notes, then run it. A case that passes is a regression guard. One that fails has found a weakness: fix `rules.ts` by principle (not by banning words), get every case green, and commit the case and the fix together.

## Layout

```
src/app/          the site's addresses: pages, api/ routes, and globals.css
src/features/     a folder for each part of the site: scrapbook, homes, flights, ...
  <name>/components/   what you see
  <name>/lib/          logic and helpers with no database
  <name>/server/       server-only: the database and outside services
  <name>/<name>.css    its styles
src/components/   UI shared by several features: top bar, ☰ menu, dialogs, toast, file drop
src/lib/          types and helpers shared by several features
src/server/       server-only code shared by several features: login, validation, rate limits
src/db/           Drizzle schema and connection (runs migrations on start)
wikidetect/       the wiki's AI detector: a Python package and its own Docker service
drizzle/          SQL migrations
```

File names are lowercase with dashes (`home-detail.tsx`), components too. The home page is `front-page`, to keep it apart from `homes`. The wiki has two parts in its `lib`: `rewrite` (prompts, pipeline and evals) and `check` (the citation checker). Node runs both directly, so their imports are relative and end in `.ts`.

Every page starts with `<TopBar>` (☰, title, actions). Each stylesheet nests its rules inside the page's root class (`.home-page { … }`), so pages can't restyle each other. Shared tokens and components (buttons, tabs, chips, `.form` fields, `.check`, the open-in-place `.rows` list and its `.addbar`, the `.drop` file box) live in `src/app/globals.css`.

## Deploying

Push to `main`. `.github/workflows/deploy.yml` SSHes into the VM and runs the [deploy repo](https://github.com/ishamehtaaa/deploy)'s `deploy.sh`, which:
1. Pulls every repo.
2. Rebuilds what changed: the `website` container, and the `detector` when `wikidetect/` changed.
3. Waits until everything is healthy, and fails the run if not.

Pull requests run a typecheck and build first (`ci.yml`).

The production `docker-compose.yml` and Caddy config live in the deploy repo. A push there deploys the same way, and Caddy changes go live on reload. The website service needs:
- port 3000
- `DB_PATH=/data/site.db`
- `SITE_PASSWORD`
- `FRIEND_KEY` (optional: the friend link)
- `ANTHROPIC_API_KEY` (the wiki and trip briefs) and `WIKIDETECT_URL` (the wiki)
- a volume on `/data`

Migrations run automatically when the server starts.

The [deploy repo](https://github.com/ishamehtaaa/deploy)'s `backup` workflow backs up the database on the server every night and keeps the newest 7 (`backups/nightly-….db` in the volume). To make one by hand, which is never deleted for you:

```sh
docker compose exec website node scripts/backup.mjs
```

Each backup is restored to a spare file and checked (SQLite's integrity check, and every table's row count against the live database) before it's kept. If that fails, the command fails and the older backups stay.

To go back to one, stop the site first and take the old database's `-wal` and `-shm` files away with it:

```sh
docker compose stop website
docker compose run --rm --no-deps website sh -c 'cd /data && mkdir -p replaced && mv site.db* replaced/ && cp backups/<name>.db site.db'
docker compose up -d website
```
