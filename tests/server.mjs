// Runs the built site on a spare port with a throwaway database, so tests never
// go near a real one. Needs `npm run build` first.
import Database from "better-sqlite3";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const PASSWORD = "test-password";
export const root = path.join(import.meta.dirname, "..");

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer().on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

export async function startSite(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "site-test-"));
  const dbPath = path.join(dir, "site.db");
  const port = await freePort();
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: root,
    env: { ...process.env, SITE_PASSWORD: PASSWORD, FRIEND_KEY: "", ANTHROPIC_API_KEY: "", HOMES_AUTO: "off", ...env, DB_PATH: dbPath },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", d => (log += d));
  child.stderr.on("data", d => (log += d));

  const stop = async () => {
    if (child.exitCode === null) {
      const gone = new Promise(resolve => child.once("exit", resolve));
      child.kill();
      await gone;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  };

  const url = `http://127.0.0.1:${port}`;
  for (let tries = 0; ; tries++) {
    if (await fetch(`${url}/api/health`).then(r => r.ok, () => false)) break;
    if (tries > 100 || child.exitCode !== null) {
      await stop();
      throw new Error(`the site didn't start (did you run npm run build?)\n${log}`);
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  // Someone at an address, the way Caddy passes it on.
  const from = (ip, cookie) => async (method, to, body) => {
    const res = await fetch(url + to, {
      method,
      redirect: "manual",
      headers: { "X-Forwarded-For": ip, ...(cookie && { Cookie: cookie }), ...(body && { "Content-Type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    let json = null;
    try {
      json = JSON.parse(bytes.toString());
    } catch {}
    return { status: res.status, headers: res.headers, bytes, json };
  };

  async function owner(ip = "198.51.100.1") {
    const res = await from(ip)("POST", "/api/session", { password: PASSWORD });
    if (res.status !== 200) throw new Error(`couldn't log in: ${res.status}`);
    return from(ip, res.headers.getSetCookie()[0].split(";")[0]);
  }

  // look straight at the database
  const rows = (sql, ...args) => {
    const db = new Database(dbPath, { readonly: true });
    try {
      return db.prepare(sql).all(...args);
    } finally {
      db.close();
    }
  };

  return { url, port, pid: child.pid, dbPath, from, owner, rows, stop };
}
