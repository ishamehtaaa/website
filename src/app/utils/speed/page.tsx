import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isOwner } from "@/server/auth";
import { utilsBase } from "../base";
import { SpeedTool } from "./SpeedTool";
import "../utils.css";

// Owner-only. The video is processed in the browser; nothing is uploaded.
export const metadata: Metadata = { title: { absolute: "speed" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SpeedPage() {
  const base = await utilsBase();
  if (!(await isOwner())) redirect(`/login?next=${encodeURIComponent(`${base}/speed`)}`);

  return (
    <div className="utils-page">
      <main className="shell">
        <header className="mast">
          <h1 className="title">
            <Link href={base || "/"} className="ut-crumb">
              utils
            </Link>{" "}
            / speed
          </h1>
        </header>
        <SpeedTool />
      </main>
    </div>
  );
}
