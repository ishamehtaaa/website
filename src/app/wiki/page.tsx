import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { requestHost, WIKI_HOST } from "@/server/hosts";
import { Modes } from "./Modes";
import "./wiki.css";

export const metadata: Metadata = { title: "wiki", robots: { index: false, follow: false } };

// Friends can look, but only I can run anything: every rewrite and check is
// paid for with my Anthropic key. On
// wiki.ishamehta.ca this page is the root.
export default async function WikiPage() {
  const who = await requireViewer("friend", (await requestHost()) === WIKI_HOST ? "/" : "/wiki");
  return (
    <div className="wiki-page shell">
      <TopBar title="wiki" />
      {who === "friend" && <p className="note">you can look around, but only isha can run these</p>}
      <Modes canRun={who === "owner"} />
    </div>
  );
}
