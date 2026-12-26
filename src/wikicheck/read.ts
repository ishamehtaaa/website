import { Worker } from "node:worker_threads";
import { answerOf } from "./thread.ts";
import type { Reading } from "./types.ts";

// claims.ts and docx.ts, in a thread that can be stopped. Their patterns are
// quick on real writing, but anyone can edit an article or send a document, and
// a long run of brackets or spaces can keep them busy for hours. On the server's
// own thread that would take the whole site down with it.
export function readApart(kind: "article" | "document", body: string, timeout?: number, signal?: AbortSignal): Promise<Reading>;
export function readApart(kind: "docx", body: Uint8Array, timeout?: number, signal?: AbortSignal): Promise<string>;
export function readApart(kind: string, body: string | Uint8Array, timeout = 30_000, signal?: AbortSignal): Promise<unknown> {
  const worker = new Worker(new URL("./readworker.ts", import.meta.url), { workerData: { kind, body }, resourceLimits: { maxOldGenerationSizeMb: 512 }, stdout: true, stderr: true, env: {} });
  return answerOf(worker, timeout, "that text", signal);
}
