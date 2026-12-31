import type { Metadata } from "next";
import { TopBar } from "@/components/top-bar";
import { requireViewer } from "@/server/auth";
import { loadPto } from "@/features/flights/server/pto";
import { loadSettings, type SettingsPayload } from "@/features/flights/server/flights";
import { isoOf } from "@/lib/dates";
import { SettingsEditor } from "@/features/flights/components/settings/settings-editor";
import "@/features/flights/flights.css";
import "@/features/flights/settings.css";

// Places to watch and places to hide, pto, and when to book. Pto is in this
// site's database; the rest is stored by the scanner (its settings.json).
export const metadata: Metadata = { title: { absolute: "flights · settings" }, robots: { index: false, follow: false } };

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
      {loaded ? (
        <SettingsEditor initial={loaded} initialPto={loadPto()} today={isoOf(Date.now())} />
      ) : (
        <>
          <TopBar friends="parent" title="settings" parent={{ href: "/flights", label: "flights" }} />
          <p className="note">{error}</p>
        </>
      )}
    </div>
  );
}
