import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { requestHost, WIKI_HOST } from "@/server/hosts";
import { Wiki } from "./Wiki";
import "./wiki.css";

export const metadata: Metadata = { title: "wiki", robots: { index: false, follow: false } };

// Owner only: every rewrite is paid for with my Anthropic key. On
// wiki.ishamehta.ca this page is the root.
export default async function WikiPage() {
  await requireViewer("owner", (await requestHost()) === WIKI_HOST ? "/" : "/wiki");
  return (
    <div className="wiki-page shell">
      <TopBar title="wiki" />
      <Wiki />
    </div>
  );
}
