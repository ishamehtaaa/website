"use client";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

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

// True when a keypress belongs to a text field or an open dialog rather than
// a page shortcut.
export const typingIn = (e: Event) =>
  !!(e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]") ||
  !!document.querySelector("dialog[open]");
