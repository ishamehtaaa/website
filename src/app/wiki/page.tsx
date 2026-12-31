import type { Metadata } from "next";
import { TopBar } from "@/components/top-bar";
import { requireApp } from "@/server/auth";
import { Modes } from "@/features/wiki/components/modes";
import "@/features/wiki/wiki.css";

export const metadata: Metadata = { title: "wiki", robots: { index: false, follow: false } };

// Friends can look, but only I can run anything: every rewrite and check is
// paid for with my Anthropic key. On
// wiki.ishamehta.ca this page is the root.
export default async function WikiPage() {
  const who = await requireApp("wiki");
  return (
    <div className="wiki-page shell">
      <TopBar title="wiki" />
      {who === "friend" && <p className="note">you can look around, but only isha can run these</p>}
      <Modes canRun={who === "owner"} />
    </div>
  );
}
