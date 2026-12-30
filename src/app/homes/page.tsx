import type { Metadata } from "next";
import { requireViewer } from "@/server/auth";
import { homesState } from "@/server/homes";
import { Homes } from "./Homes";
import "./homes.css";

// Just me: homes to rent that fit my settings, the ones with the best photos first.
export const metadata: Metadata = { title: { absolute: "homes" }, robots: { index: false, follow: false } };

export default async function HomesPage() {
  await requireViewer("owner", "/homes");
  return (
    <div className="homes-page shell">
      <Homes state={homesState()} />
    </div>
  );
}
