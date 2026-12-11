import type { Metadata } from "next";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { utilsBase } from "@/server/hosts";
import "./utils.css";

// Unlisted, for me and friends (the friend link): small tools. Also the root of
// utils.ishamehta.ca.
export const metadata: Metadata = { title: { absolute: "utils" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const TOOLS = [{ path: "/speed", name: "speed", about: "speed a video up and save it for Instagram" }];

export default async function UtilsPage() {
  const base = await utilsBase();
  await requireViewer("friend", base || "/");
  return (
    <div className="utils-page shell">
      <TopBar title="utils" />
      <ul className="ut-list">
        {TOOLS.map(t => (
          <li key={t.path}>
            <Link href={base + t.path}>{t.name}</Link>
            <span>{t.about}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
