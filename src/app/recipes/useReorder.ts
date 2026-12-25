"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

const EDGE = 70; // this near the top or bottom of the screen, the page scrolls along

// Dragging a list's rows by their grips. The row follows the pointer and a
// line shows where it will land. Nothing moves in the list until it's let go.
// range: the first and last places a row may go.
export function useReorder(range: (from: number) => [number, number], onMove: (from: number, to: number) => void) {
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number } | null>(null);
  const stop = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stop.current?.(), []);

  function start(event: PointerEvent, from: number) {
    if (event.button !== 0 || stop.current) return;
    event.preventDefault();
    const items = [...list.current!.querySelectorAll<HTMLElement>(":scope > [data-row]")];
    const [first, last] = range(from);
    // middles on the page, before anything moves
    const middles = items.map(item => {
      const box = item.getBoundingClientRect();
      return box.top + box.height / 2 + window.scrollY;
    });
    const startY = event.clientY + window.scrollY;
    let clientY = event.clientY;
    let frame = 0;
    let to = from;

    const place = () => {
      const dy = clientY + window.scrollY - startY;
      const middle = middles[from] + dy;
      to = from;
      while (to < last && middle > middles[to + 1]) to++;
      while (to > first && middle < middles[to - 1]) to--;
      return dy;
    };
    const follow = () => {
      const near = clientY < EDGE ? clientY - EDGE : Math.max(0, clientY - (window.innerHeight - EDGE));
      if (near) window.scrollBy(0, near / 5);
      const dy = place();
      setDrag({ from, to, dy });
      frame = requestAnimationFrame(follow);
    };
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId === event.pointerId) clientY = e.clientY;
    };
    const finish = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      clientY = e.clientY;
      place();
      stop.current?.();
      if (e.type === "pointerup" && to !== from) onMove(from, to);
    };
    stop.current = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      stop.current = undefined;
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    frame = requestAnimationFrame(follow);
  }

  return { list, drag, start };
}
