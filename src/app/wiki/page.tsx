import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { requestHost, WIKI_HOST } from "@/server/hosts";
import { Modes } from "./Modes";
import "./wiki.css";

export const metadata: Metadata = { title: "wiki", robots: { index: false, follow: false } };

// Owner only: every rewrite and check is paid for with my Anthropic key. On
// wiki.ishamehta.ca this page is the root.
export default async function WikiPage() {
  await requireViewer("owner", (await requestHost()) === WIKI_HOST ? "/" : "/wiki");
  return (
    <div className="wiki-page shell">
      <TopBar title="wiki" />
      <Modes />
    </div>
  );
}
