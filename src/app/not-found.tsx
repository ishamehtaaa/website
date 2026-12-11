import type { Metadata } from "next";
import { LoginLink } from "@/components/SideNavDrawer";

export const metadata: Metadata = { title: "not found" };

// Also what a private board looks like to someone without access, so it offers
// a way in for the owner when they're logged out.
export default function NotFound() {
  return (
    <div className="deadend">
      <div className="deadend-card">
        <p>404 — there&apos;s nothing here</p>
        <nav>
          <a className="btn" href="/">
            ← back home
          </a>
          <LoginLink className="btn" />
        </nav>
      </div>
    </div>
  );
}
