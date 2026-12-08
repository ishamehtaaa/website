// Set the home page's visitor count back to 0 (or to a number: reset-count 42).
import Database from "better-sqlite3";
import path from "node:path";

const dbPath = process.env.DB_PATH || path.join(process.cwd(), "data", "site.db");
const visits = Number(process.argv[2] || 0);
new Database(dbPath).prepare("UPDATE counter SET visits = ? WHERE id = 1").run(visits);
console.log(`visitor count is now ${visits}`);
