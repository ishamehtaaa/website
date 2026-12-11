import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MenuButton } from "@/components/SideNavDrawer";
import { isFriend } from "@/server/auth";
import { utilsBase } from "../base";
import { SpeedTool } from "./SpeedTool";
import "../utils.css";

// For me and friends. The video is processed in the browser; nothing is uploaded.
export const metadata: Metadata = { title: { absolute: "speed" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SpeedPage() {
  const base = await utilsBase();
  if (!(await isFriend())) redirect(`/login?next=${encodeURIComponent(`${base}/speed`)}`);

  return (
    <div className="utils-page">
      <main className="shell">
        <header className="mast">
          <span className="mast-l">
            <MenuButton />
            <h1 className="title">
            <Link href={base || "/"} className="ut-crumb">
              utils
            </Link>{" "}
            / speed
            </h1>
          </span>
        </header>
        <SpeedTool />
      </main>
    </div>
  );
}
