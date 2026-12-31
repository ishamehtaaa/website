"use client";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

// A slider with one or two ends. What's dragged is drawn over see-through
// range inputs, and leans the way it's going. It's picked when you let go.
export function Slide({
  label,
  names,
  show,
  value,
  max,
  step,
  gap = 0,
  onPick,
  children,
  tag,
  behind,
}: {
  label?: string;
  names: string[]; // one for each end
  show: (value: number[]) => string;
  value: number[];
  max: number;
  step: number;
  gap?: number; // how close the ends can get
  onPick: (value: number[]) => void;
  children: ReactNode;
  tag?: (value: number) => string; // said under each end
  behind?: (now: number[]) => ReactNode; // a scene that follows the drag
}) {
  const box = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(value);
  const [lean, setLean] = useState<{ end: number; by: number } | null>(null);
  // set from elsewhere, like a reset
  const [last, setLast] = useState(value.join());
  if (last !== value.join()) {
    setLast(value.join());
    setNow(value);
  }

  // React's onChange is every step of the drag. The browser's own is letting go
  useEffect(() => {
    const el = box.current!;
    const done = () => {
      setLean(null);
      if (now.join() !== value.join()) onPick(now);
    };
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  });

  function drag(end: number, to: number) {
    const v = names.length === 1 ? to : end === 0 ? Math.min(to, now[1] - gap) : Math.max(to, now[0] + gap);
    if (v === now[end]) return;
    setLean({ end, by: v > now[end] ? 1 : -1 });
    setNow(now.map((n, i) => (i === end ? v : n)));
  }
  const from = names.length === 1 ? 0 : now[0] / max;
  const to = now.at(-1)! / max;
  return (
    <div className="hm-row">
      {label && (
        <p>
          {label} <b>{show(now)}</b>
        </p>
      )}
      <div className="hm-slide" ref={box} style={{ "--from": from, "--to": to } as CSSProperties}>
        {behind?.(now)}
        {names.map((name, i) => (
          <span key={name} className="hm-end" style={{ "--p": now[i] / max, "--lean": lean?.end === i ? lean.by : 0 } as CSSProperties} aria-hidden="true">
            {children}
            {tag && <b>{tag(now[i])}</b>}
          </span>
        ))}
        {names.map((name, i) => (
          <input key={name} type="range" aria-label={name} aria-valuetext={show(now)} min={0} max={max} step={step} value={now[i]} onChange={e => drag(i, Number(e.target.value))} />
        ))}
      </div>
    </div>
  );
}
