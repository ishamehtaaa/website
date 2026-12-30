"use client";

import { useEffect, useState } from "react";
import { Tabs } from "@/components/Tabs";
import { Sources } from "./Sources";
import { Wiki } from "./Wiki";

// The wiki page's two tools. Both stay on the page, one of them hidden, so
// looking at the other doesn't stop a rewrite or a check I'm paying for. The
// address remembers which (#sources), so a refresh or a link comes back to it.

const MODES = ["rewrite", "sources"] as const;

export function Modes({ canRun }: { canRun: boolean }) {
  const [mode, setMode] = useState<(typeof MODES)[number]>("rewrite");

  useEffect(() => {
    const read = () => setMode(location.hash === "#sources" ? "sources" : "rewrite");
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  function pick(next: typeof mode) {
    setMode(next);
    history.replaceState(null, "", next === "sources" ? "#sources" : location.pathname + location.search);
  }

  return (
    <>
      <div className="modes">
        <Tabs label="what to do" options={MODES} value={mode} onPick={pick} />
      </div>
      <fieldset className="wiki-tools" disabled={!canRun}>
        <div hidden={mode !== "rewrite"}>
          <Wiki />
        </div>
        <div hidden={mode !== "sources"}>
          <Sources />
        </div>
      </fieldset>
    </>
  );
}
