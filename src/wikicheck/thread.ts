import type { Worker } from "node:worker_threads";

// Waits for a thread's one message. A stranger's file or text can be made to
// run for hours or fill the memory, so that work is done in a thread, and this
// ends the thread when it takes too long or nobody's waiting any more.
export function answerOf<T>(worker: Worker, timeout: number, what: string, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const left = () => stop(new Error("nobody is waiting"));
    const over = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", left);
      void worker.terminate();
    };
    const stop = (err: Error) => {
      reject(err);
      over();
    };
    const timer = setTimeout(() => stop(new Error(`${what} took too long`)), timeout);
    signal?.addEventListener("abort", left);
    if (signal?.aborted) left();
    worker.on("message", (got: T) => {
      resolve(got);
      over();
    });
    worker.on("error", err => stop(err instanceof Error ? err : new Error(String(err))));
    worker.on("exit", () => stop(new Error(`the thread reading ${what} stopped`)));
  });
}
