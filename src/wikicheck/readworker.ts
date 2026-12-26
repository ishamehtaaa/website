import { parentPort, workerData } from "node:worker_threads";
import { readArticle, readDocument } from "./claims.ts";
import { readDocx } from "./docx.ts";

// The thread read.ts starts.
const { kind, body } = workerData as { kind: string; body: string | Uint8Array };
parentPort?.postMessage(typeof body !== "string" ? readDocx(body) : kind === "article" ? readArticle(body) : readDocument(body));
