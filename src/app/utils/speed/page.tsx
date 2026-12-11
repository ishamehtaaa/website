import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { utilsBase } from "@/server/hosts";
import { SpeedTool } from "./SpeedTool";
import "../utils.css";

// For me and friends. The video is processed in the browser; nothing is uploaded.
export const metadata: Metadata = { title: { absolute: "speed" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SpeedPage() {
  const base = await utilsBase();
  await requireViewer("friend", `${base}/speed`);
  return (
    <div className="utils-page shell">
      <TopBar title="speed" parent={{ href: base || "/", label: "utils" }} />
      <SpeedTool />
    </div>
  );
}
