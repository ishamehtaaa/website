import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isOwner } from "@/server/auth";
import { utilsBase } from "./base";
import "./utils.css";

// Owner-only and unlisted: small tools for me. Also the root of
// utils.ishamehta.ca.
export const metadata: Metadata = { title: { absolute: "utils" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const TOOLS = [{ path: "/speed", name: "speed", about: "speed a video up and save it for Instagram" }];

export default async function UtilsPage() {
  const base = await utilsBase();
  if (!(await isOwner())) redirect(`/login?next=${encodeURIComponent(base || "/")}`);

  return (
    <div className="utils-page">
      <main className="shell">
        <header className="mast">
          <h1 className="title">utils</h1>
        </header>
        <ul className="ut-list">
          {TOOLS.map(t => (
            <li key={t.path}>
              <Link href={base + t.path}>{t.name}</Link>
              <span>{t.about}</span>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
