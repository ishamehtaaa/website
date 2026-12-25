"use client";
import type { ReactNode } from "react";

// A row of filters or views, the current one filled in (.tabs in globals.css).
// The option is its own label unless `show` says otherwise. Rows of links
// (recipes, boards) use the same classes with aria-current.
export function Tabs<T extends string>({
  label,
  options,
  value,
  onPick,
  show = option => option,
  children,
}: {
  label: string;
  options: readonly T[];
  value: T | null;
  onPick: (option: T) => void;
  show?: (option: T) => ReactNode;
  // anything after the last tab
  children?: ReactNode;
}) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o} type="button" className="tab" aria-pressed={o === value} onClick={() => onPick(o)}>
          {show(o)}
        </button>
      ))}
      {children}
    </div>
  );
}
