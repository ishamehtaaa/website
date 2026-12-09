import type { Metadata } from "next";
import { Geist } from "next/font/google";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isOwner } from "@/server/auth";
import { loadSettings, type SettingsPayload } from "@/server/flights";
import { SettingsEditor } from "./SettingsEditor";
import "../flights.css";
import "./settings.css";

// Your places, trips and limits. They're stored by the scanner (its
// settings.json), not in either repo; saving starts a fresh scan.
export const metadata: Metadata = { title: { absolute: "flights · settings" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const geist = Geist({ subsets: ["latin"], variable: "--fl-font" });

export default async function FlightSettingsPage() {
  if (!(await isOwner())) redirect(`/login?next=${encodeURIComponent("/flights/settings")}`);
  let loaded: SettingsPayload | null = null;
  let error = "";
  try {
    loaded = await loadSettings();
  } catch (e) {
    error = e instanceof Error ? e.message : "can't reach the flight scanner";
  }
  return (
    <div className={`flights-page ${geist.variable}`}>
      <main>
        <header className="mast">
          <span className="brand">
            <Link href="/flights" className="back">
              flights
            </Link>{" "}
            <span className="from">settings</span>
          </span>
          {loaded && <span className="stamp">from {loaded.origin} · {loaded.currency}</span>}
        </header>
        {loaded ? <SettingsEditor initial={loaded} /> : <p className="fl-error">{error}</p>}
      </main>
    </div>
  );
}
