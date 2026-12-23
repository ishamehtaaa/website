"use client";
import { useState, type FormEvent } from "react";
import { logout } from "@/components/SideNavDrawer";
import { api, errorMessage } from "@/lib/api";

export function LoginForm({ next, enabled }: { next: string; enabled: boolean }) {
  const [status, setStatus] = useState(enabled ? "" : "login isn't set up on this server");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get("password");
    setBusy(true);
    setStatus("");
    try {
      await api("/api/session", { body: { password } });
      window.location.href = next;
    } catch (err) {
      setStatus(errorMessage(err, "that didn't work"));
      setBusy(false);
    }
  }

  return (
    <form className="login-form" onSubmit={submit}>
      <div>
        <label className="label" htmlFor="password">
          password
        </label>
        <input
          className="input"
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
        />
      </div>
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={busy || !enabled}>
          log in
        </button>
      </div>
      <p className="err" aria-live="polite">
        {status}
      </p>
    </form>
  );
}

export function LogoutButton() {
  return (
    <button type="button" className="btn" onClick={logout}>
      log out
    </button>
  );
}
