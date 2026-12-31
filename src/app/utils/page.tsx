import type { Metadata } from "next";
import Link from "next/link";
import { TopBar } from "@/components/top-bar";
import { requireApp } from "@/server/auth";
import { utilsBase } from "@/server/hosts";
import "@/features/utils/utils.css";

// Unlisted, for me and friends (the friend link): small tools. Also the root of
// utils.ishamehta.ca.
export const metadata: Metadata = { title: { absolute: "utils" }, robots: { index: false, follow: false } };

const TOOLS = [{ path: "/speed", name: "speed", about: "speed a video up and save it for Instagram" }];

export default async function UtilsPage() {
  const base = await utilsBase();
  await requireApp("utils", base || "/");
  return (
    <div className="utils-page shell">
      <TopBar title="utils" />
      <ul className="rows">
        {TOOLS.map(t => (
          <li key={t.path} className="entry">
            <Link className="row" href={base + t.path}>
              <span className="r-title">{t.name}</span>
              <span className="r-meta">{t.about}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
