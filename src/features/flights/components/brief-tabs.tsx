"use client";
import { useState, type ReactNode } from "react";
import { Tabs } from "@/components/tabs";

export type Panel = { key: string; label: string; count?: number; body: ReactNode };

// A brief's parts, one on screen at a time, starting with the first there is.
// The rest are in the page but hidden, so switching is instant.
export function BriefTabs({ panels }: { panels: Panel[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const now = panels.find(p => p.key === picked) ?? panels[0];
  if (!now) return null;
  return (
    <>
      <Tabs
        label="parts of this plan"
        options={panels.map(p => p.key)}
        value={now.key}
        onPick={setPicked}
        show={key => {
          const p = panels.find(x => x.key === key)!;
          return (
            <>
              {p.label}
              {!!p.count && <span className="cnt"> {p.count}</span>}
            </>
          );
        }}
      />
      {panels.map(p => (
        <div key={p.key} className="b-panel" hidden={p !== now}>
          {p.body}
        </div>
      ))}
    </>
  );
}
