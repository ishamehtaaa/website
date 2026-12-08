"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { flash } from "./Flash";

// "log in" for visitors (comes back to this page afterwards), "log out" for
// the owner.
export function AuthControl({ owner, here, afterLogout }: { owner: boolean; here: string; afterLogout?: string }) {
  const [busy, setBusy] = useState(false);

  if (!owner) {
    return (
      <a className="auth-control" href={`/login?next=${encodeURIComponent(here)}`}>
        log in
      </a>
    );
  }

  async function logout() {
    setBusy(true);
    try {
      await api("/api/session", { method: "DELETE" });
      window.location.href = afterLogout ?? here;
    } catch {
      setBusy(false);
      flash("couldn't log out, try again");
    }
  }

  return (
    <button type="button" className="auth-control" onClick={logout} disabled={busy}>
      log out
    </button>
  );
}
