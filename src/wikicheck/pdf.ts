import { Worker } from "node:worker_threads";
import { answerOf } from "./thread.ts";

type Pdf = { pages: string[]; title: string };

// A PDF's text, page by page, read in a thread of its own. One at a time,
// because each may take hundreds of megabytes and the server has little.
let tail: Promise<unknown> = Promise.resolve();
export function readPdf(body: Uint8Array, { timeout = 60_000, signal }: { timeout?: number; signal?: AbortSignal } = {}): Promise<Pdf> {
  const mine = tail.then(() => {
    signal?.throwIfAborted();
    const worker = new Worker(new URL("./pdfworker.ts", import.meta.url), { workerData: { body }, resourceLimits: { maxOldGenerationSizeMb: 768 }, stdout: true, stderr: true, env: {} });
    return answerOf<Pdf>(worker, timeout, "the PDF", signal);
  });
  tail = mine.catch(() => {});
  return mine;
}
