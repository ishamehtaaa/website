"use client";
import { useEffect } from "react";

// The summary's best price links to #w-<date>; open that trip when it's clicked
// (a closed <details> doesn't open itself on navigation).
export function OpenOnHash() {
  useEffect(() => {
    const open = () => {
      const el = location.hash && document.getElementById(location.hash.slice(1));
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
        el.scrollIntoView({ block: "start", behavior: "smooth" });
      }
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return null;
}
