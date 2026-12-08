// Copy the live database to data/backups/<timestamp>.db (safe while running).
//   npm run backup            locally
//   docker compose exec website node scripts/backup.mjs   on the server
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const dbPath = process.env.DB_PATH || path.join(process.cwd(), "data", "site.db");
const dir = path.join(path.dirname(dbPath), "backups");
fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
await new Database(dbPath, { readonly: true }).backup(out);
console.log(`backed up to ${out}`);
