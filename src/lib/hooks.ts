"use client";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from "react";
import { errorMessage } from "./api";

// Phones, for useMediaQuery and matchMedia: the same line as the CSS breakpoint.
export const PHONE = "(max-width: 640px)";

// True when the media query matches. False on the server and during hydration,
// then the real value.
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

const noSubscribe = () => () => {};

// False in the server render and during hydration, true afterwards. For output
// that depends on the visitor's clock or locale.
export const useHydrated = () => useSyncExternalStore(noSubscribe, () => true, () => false);

// A ref that always holds the latest value, for event listeners set up once.
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

// A delete waiting for its second tap: what's armed (or null). One that isn't
// confirmed quietly disarms after a few seconds. ready() is false just after
// arming, so a double-click can't be both taps.
export function useArmed<T>() {
  const [armed, setValue] = useState<T | null>(null);
  const since = useRef(0);
  const setArmed = useCallback((value: T | null) => {
    since.current = Date.now();
    setValue(value);
  }, []);
  const ready = () => Date.now() - since.current > 500;
  useEffect(() => {
    if (armed === null) return;
    const timer = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(timer);
  }, [armed, setArmed]);
  return [armed, setArmed, ready] as const;
}

// A form's trip to the server: busy while it's away, and what to say if it
// failed. Most forms leave the page once they've saved, so busy stays on (no
// second save on the way out) unless the form `stays`.
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(fail: string, work: () => Promise<unknown>, { stays = false } = {}) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
      if (stays) setBusy(false);
    } catch (err) {
      setError(errorMessage(err, fail));
      setBusy(false);
    }
  }
  return { busy, error, setError, save };
}

// A panel that opens from a button (.pop in globals.css): spread `button` on
// the button and `panel` on the panel. The browser closes it on Escape or a
// press elsewhere.
export function usePopover() {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const anchor = `--pop${id.replace(/[^\w-]/g, "")}`;
  return {
    ref,
    close: () => ref.current?.hidePopover(),
    button: { popoverTarget: id, style: { anchorName: anchor } as CSSProperties },
    panel: { id, ref, popover: "auto" as const, style: { positionAnchor: anchor } as CSSProperties },
  };
}

// True when a keypress belongs to a text field or an open dialog rather than
// a page shortcut.
export const typingIn = (e: Event) =>
  !!(e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]") ||
  !!document.querySelector("dialog[open]");

// Cmd/Ctrl+Enter submits the form, from any field (put it on the <form>).
export function submitOnModEnter(e: KeyboardEvent<HTMLFormElement>) {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    e.currentTarget.requestSubmit();
  }
}

// The on-screen keyboard shrinks only the visual viewport, so anything pinned
// to the bottom of the screen would sit under the keys. Lift it by the
// overlap while it's mounted. Returns the cleanup.
export function liftAboveKeyboard(el: HTMLElement): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const lift = () => {
    const gap = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    el.style.transform = gap ? `translateY(${-gap}px)` : "";
  };
  lift();
  vv.addEventListener("resize", lift);
  vv.addEventListener("scroll", lift);
  return () => {
    vv.removeEventListener("resize", lift);
    vv.removeEventListener("scroll", lift);
    el.style.transform = "";
  };
}
