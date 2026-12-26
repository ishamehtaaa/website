// Copy the live database to data/backups/<timestamp>.db (safe while running),
// then restore the copy and check it. It only becomes a backup if that works,
// so a damaged one is never kept, and never pushes out a good one.
//   npm run backup                 locally
//   docker compose exec website node scripts/backup.mjs            on the server
// With --keep 7 it's called nightly-<timestamp>.db, and all but the newest 7 of
// those are deleted. Backups made without --keep are never deleted.
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { keep: { type: "string" } } });
const keep = values.keep === undefined ? Infinity : Number(values.keep);
if (values.keep !== undefined && !(Number.isInteger(keep) && keep > 0)) throw new Error("--keep needs a number, 1 or more");

const dbPath = process.env.DB_PATH || path.join(process.cwd(), "data", "site.db");
const dir = path.join(path.dirname(dbPath), "backups");
fs.mkdirSync(dir, { recursive: true });
const name = `${keep === Infinity ? "" : "nightly-"}${new Date().toISOString().replace(/[:.]/g, "-")}.db`;
const out = path.join(dir, name);
const copy = `${out}.unchecked`;
const restored = `${out}.restored`;

const remove = file => ["", "-wal", "-shm", "-journal"].forEach(end => fs.rmSync(file + end, { force: true }));

// How many rows each table has.
function counts(db) {
  const tables = db.prepare("select name from sqlite_schema where type = 'table' order by name").pluck().all();
  return Object.fromEntries(tables.map(t => [t, db.prepare(`select count(*) from "${t.replaceAll('"', '""')}"`).pluck().get()]));
}

try {
  // One read transaction for the counts and the copy, so both see the same
  // moment even if the site is writing.
  const live = new Database(dbPath, { readonly: true });
  live.exec("begin");
  const expected = counts(live);
  await live.backup(copy);
  live.exec("commit");
  live.close();

  // Restore it the way you would for real: put the file somewhere else and open
  // it as the site does.
  fs.copyFileSync(copy, restored);
  const db = new Database(restored);
  db.pragma("journal_mode = WAL");
  const problems = db.pragma("integrity_check", { simple: true });
  if (problems !== "ok") throw new Error(`the copy is damaged: ${problems}`);
  const found = counts(db);
  for (const [table, rows] of Object.entries(expected)) {
    if (found[table] !== rows) throw new Error(`${table} has ${rows} rows but the copy has ${found[table] ?? "no such table"}`);
  }
  db.close();
  fs.renameSync(copy, out);

  const rows = Object.values(expected).reduce((a, b) => a + b, 0);
  console.log(`backed up to ${out} (restored and checked: ${Object.keys(expected).length} tables, ${rows} rows)`);

  // oldest first
  const old = fs.readdirSync(dir).filter(f => /^nightly-\d{4}-\d\d-\d\dT[\d-]+Z\.db$/.test(f)).sort();
  for (const file of old.slice(0, Math.max(0, old.length - keep))) fs.rmSync(path.join(dir, file));
} catch (err) {
  console.error(`backup failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  remove(copy);
  remove(restored);
}
