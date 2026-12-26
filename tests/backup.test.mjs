// scripts/backup.mjs: a backup only counts once it has been restored and checked.
import Database from "better-sqlite3";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { root } from "./server.mjs";

let dir, dbPath, backups;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "backup-test-"));
  dbPath = path.join(dir, "site.db");
  backups = path.join(dir, "backups");
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  for (const table of ["scrapbook", "bookshelf", "guestbook"]) {
    db.exec(`create table ${table} (id integer primary key, content text)`);
    const add = db.prepare(`insert into ${table} (content) values (?)`);
    for (let i = 0; i < 200; i++) add.run(`${table} ${i} ${"x".repeat(2000)}`);
  }
  db.close();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const backup = (...args) => spawnSync(process.execPath, [path.join(root, "scripts/backup.mjs"), ...args], { env: { ...process.env, DB_PATH: dbPath }, encoding: "utf8" });
const kept = () => (fs.existsSync(backups) ? fs.readdirSync(backups).sort() : []);

test("a backup restores with everything in it, even while the site is writing", () => {
  const live = new Database(dbPath);
  live.exec("begin immediate; insert into guestbook (content) values ('not finished')");
  const run = backup();
  live.exec("commit");
  live.close();
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /restored and checked/);
  assert.equal(kept().length, 1);
  const restored = new Database(path.join(backups, kept()[0]), { readonly: true });
  for (const table of ["scrapbook", "bookshelf", "guestbook"]) {
    assert.equal(restored.prepare(`select count(*) n from ${table}`).get().n, 200);
  }
  restored.close();
});

test("a damaged database fails the backup and leaves the good ones", () => {
  assert.equal(backup("--keep", "1").status, 0);
  const good = kept();
  const { size } = fs.statSync(dbPath);
  const file = fs.openSync(dbPath, "r+");
  fs.writeSync(file, Buffer.alloc(40_000, 0xff), 0, 40_000, Math.floor(size / 2));
  fs.closeSync(file);
  const run = backup("--keep", "1");
  assert.notEqual(run.status, 0, `a damaged copy was called a backup: ${run.stdout}`);
  assert.deepEqual(kept(), good);
});

test("--keep holds on to its newest backups, and never deletes one made by hand", () => {
  fs.mkdirSync(backups);
  fs.writeFileSync(path.join(backups, "before-the-move.db"), "mine");
  for (let i = 0; i < 3; i++) assert.equal(backup().status, 0);
  const byHand = kept();
  assert.equal(byHand.length, 4);
  for (let i = 0; i < 4; i++) assert.equal(backup("--keep", "2").status, 0);
  assert.equal(kept().length, 6);
  for (const file of byHand) assert.ok(kept().includes(file), `${file} is still there`);
  assert.notEqual(backup("--keep", "none").status, 0);
});
