"use client";
import { useEffect } from "react";

// Forms with something typed that isn't saved yet. While there are any,
// leaving the page asks first (the browser's own question), and anything on
// the page that would close a form asks through okToLeave().
const unsaved = new Set<object>();

const warn = (e: BeforeUnloadEvent) => {
  if (unsaved.size) e.preventDefault();
};

export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const me = {};
    unsaved.add(me);
    window.addEventListener("beforeunload", warn);
    return () => {
      unsaved.delete(me);
      if (!unsaved.size) window.removeEventListener("beforeunload", warn);
    };
  }, [dirty]);
}

// True when nothing would be lost, or when I say to lose it.
export const okToLeave = () => !unsaved.size || window.confirm("discard your changes?");
