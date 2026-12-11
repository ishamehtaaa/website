import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { loadSettings, type SettingsPayload } from "@/server/flights";
import { SettingsEditor } from "./SettingsEditor";
import "../flights.css";
import "./settings.css";

// Your places, trips and limits. They're stored by the scanner (its
// settings.json), not in either repo; saving starts a fresh scan.
export const metadata: Metadata = { title: { absolute: "flights · settings" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function FlightSettingsPage() {
  await requireViewer("owner", "/flights/settings");
  let loaded: SettingsPayload | null = null;
  let error = "";
  try {
    loaded = await loadSettings();
  } catch (e) {
    error = e instanceof Error ? e.message : "can't reach the flight scanner";
  }
  return (
    <div className="flights-page shell">
      <TopBar title="settings" parent={{ href: "/flights", label: "flights" }}>
        {loaded && (
          <span className="stamp">
            from {loaded.origin} · {loaded.currency}
          </span>
        )}
      </TopBar>
      {loaded ? <SettingsEditor initial={loaded} /> : <p className="note">{error}</p>}
    </div>
  );
}
