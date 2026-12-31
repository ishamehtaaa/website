import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { loadHomeSettings } from "@/server/homes";
import { HomeSettingsForm } from "./HomeSettingsForm";
import "../homes.css";

export const metadata: Metadata = { title: { absolute: "homes · settings" }, robots: { index: false, follow: false } };

export default async function HomeSettingsPage() {
  await requireViewer("owner", "/homes/settings");
  return (
    <div className="homes-page shell">
      <TopBar friends="parent" title="settings" parent={{ href: "/homes", label: "homes" }} />
      <main className="column">
        <HomeSettingsForm initial={loadHomeSettings()} />
      </main>
    </div>
  );
}
