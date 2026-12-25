"use client";
import { useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/api";

// A short status message at the bottom of the screen, from anywhere:
//   flash("saved")
//   flash("removed", { action: { label: "undo", run: putItBack } })
const EVENT = "site:flash";
type Message = { text: string; ms: number; action?: { label: string; run: () => void } };

export function flash(text: string, { ms = 3500, action }: Partial<Omit<Message, "text">> = {}) {
  window.dispatchEvent(new CustomEvent<Message>(EVENT, { detail: { text, ms, action } }));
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
  const [message, setMessage] = useState<Message | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = (e: Event) => {
      const next = (e as CustomEvent<Message>).detail;
      setMessage(next);
      clearTimeout(timer);
      timer = setTimeout(() => setMessage(null), next.ms);
    };
    window.addEventListener(EVENT, show);
    return () => {
      window.removeEventListener(EVENT, show);
      clearTimeout(timer);
    };
  }, []);

  // a popover, shown afresh each time, so it sits over any open dialog
  useEffect(() => {
    const el = box.current!;
    if (el.matches(":popover-open")) el.hidePopover();
    if (message) el.showPopover();
  }, [message]);

  return (
    <div className="flash" role="status" popover="manual" ref={box}>
      {message?.text}
      {message?.action && (
        <button
          type="button"
          className="textlink"
          onClick={() => {
            message.action!.run();
            setMessage(null);
          }}
        >
          {message.action.label}
        </button>
      )}
    </div>
  );
}
