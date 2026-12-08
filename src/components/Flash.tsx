"use client";
import { useEffect, useState } from "react";

// A short status message at the bottom of the screen, from anywhere:
//   flash("saved")
const EVENT = "site:flash";

export function flash(message: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: message }));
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
