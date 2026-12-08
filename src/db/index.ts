import "server-only";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

export type DB = BetterSQLite3Database<typeof schema>;

// Production sets DB_PATH (a mounted /data volume); locally it's data/site.db.
export const dbPath = () => process.env.DB_PATH || path.join(process.cwd(), "data", "site.db");

function open(): DB {
  const file = dbPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("busy_timeout = 5000");
  upgradeLegacy(sqlite);
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return db;
}

// Databases from before migrations existed may predate some columns. Bring them
// up to the baseline shape so drizzle/0000_baseline.sql applies cleanly. Only
// runs on a database that has never seen a migration.
function upgradeLegacy(sqlite: Database.Database) {
  const exists = (table: string) =>
    !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  if (exists("__drizzle_migrations")) return;
  const addMissing = (table: string, columns: Record<string, string>) => {
    if (!exists(table)) return;
    const have = new Set(
      (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name),
    );
    for (const [name, type] of Object.entries(columns)) {
      if (!have.has(name)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  };
  addMissing("scrapbook", {
    scale: "REAL NOT NULL DEFAULT 1",
    mx: "REAL",
    my: "REAL",
    mscale: "REAL",
    board_id: "INTEGER REFERENCES boards(id)",
  });
  addMissing("bookshelf", { status: "TEXT NOT NULL DEFAULT 'read'" });
}

// One connection per process, kept on globalThis so dev hot-reloads reuse it.
const globalForDb = globalThis as unknown as { __db?: DB };

export function getDb(): DB {
  globalForDb.__db ??= open();
  return globalForDb.__db;
}

export * as t from "./schema";
