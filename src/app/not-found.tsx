import type { Metadata } from "next";
import { LostBoat } from "@/components/lost-boat";
import { LoginLink } from "@/components/side-nav-drawer";
import { TopBar } from "@/components/top-bar";

export const metadata: Metadata = { title: "not found" };

// Also what a private board looks like to someone without access, so it offers
// a way in for the owner when they're logged out.
export default function NotFound() {
  return (
    <div className="shell">
      <TopBar title="there's nothing here" friends={false} />
      <nav className="form-actions">
        <a className="btn" href="/">
          ← back home
        </a>
        <LoginLink className="btn" />
      </nav>
      <LostBoat />
    </div>
  );
}
