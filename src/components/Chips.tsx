"use client";
import type { ComponentProps, ReactNode } from "react";

// A choice that's on or off, filled in while it's on (.chip in globals.css).
export const Chip = ({ on, ...props }: { on: boolean } & Omit<ComponentProps<"button">, "type" | "className" | "aria-pressed">) => (
  <button {...props} type="button" className="chip" aria-pressed={on} />
);

// A row of them, any number on at once. For just one at a time, see Tabs.
export function Chips<T extends string>({
  label,
  options,
  on,
  onFlip,
  show = option => option,
  disabled,
}: {
  label: string;
  options: readonly T[];
  on: readonly T[];
  onFlip: (option: T) => void;
  show?: (option: T) => ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(o => (
        <Chip key={o} on={on.includes(o)} disabled={disabled} onClick={() => onFlip(o)}>
          {show(o)}
        </Chip>
      ))}
    </div>
  );
}
