"use client";
import { useEffect, useState } from "react";
import { errorMessage } from "@/lib/api";

// A short status message at the bottom of the screen, from anywhere:
//   flash("saved")
const EVENT = "site:flash";

export function flash(message: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: message }));
}

// A change sent to the server; if it fails, say so (fail: what to say,
// unless the server said why).
export async function attempt<T>(fail: string, change: () => Promise<T>): Promise<T | undefined> {
  try {
    return await change();
  } catch (err) {
    flash(errorMessage(err, fail));
  }
}

export function Flash() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = (e: Event) => {
      setMessage((e as CustomEvent<string>).detail);
      clearTimeout(timer);
      timer = setTimeout(() => setMessage(null), 3500);
    };
    window.addEventListener(EVENT, show);
    return () => {
      window.removeEventListener(EVENT, show);
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className="flash" role="status" hidden={!message}>
      {message}
    </div>
  );
}
