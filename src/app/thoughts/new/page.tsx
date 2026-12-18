import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { ThoughtEditor } from "../ThoughtEditor";
import "../thoughts.css";

export const metadata: Metadata = { title: "new thought", robots: { index: false, follow: false } };

export default async function NewThoughtPage() {
  await requireViewer("owner", "/thoughts/new");
  return (
    <div className="thoughts-page shell">
      <TopBar title="new" parent={{ href: "/thoughts", label: "thoughts" }} />
      <main>
        <ThoughtEditor />
      </main>
    </div>
  );
}
