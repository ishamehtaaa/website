import type { Metadata } from "next";
import { TopBar } from "@/components/top-bar";
import { requireApp } from "@/server/auth";
import { utilsBase } from "@/server/hosts";
import { SpeedTool } from "@/features/utils/components/speed-tool";
import "@/features/utils/utils.css";

// For me and friends. The video is processed in the browser; nothing is uploaded.
export const metadata: Metadata = { title: { absolute: "speed" }, robots: { index: false, follow: false } };

export default async function SpeedPage() {
  const base = await utilsBase();
  await requireApp("utils", `${base}/speed`);
  return (
    <div className="utils-page shell">
      <TopBar title="speed" parent={{ href: base || "/", label: "utils" }} />
      <SpeedTool />
    </div>
  );
}
