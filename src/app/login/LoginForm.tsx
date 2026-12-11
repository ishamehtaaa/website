"use client";
import { useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";

export function LoginForm({ next, enabled }: { next: string; enabled: boolean }) {
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState(enabled ? "" : "login isn't set up on this server");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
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
    <form className="login-card" onSubmit={submit}>
      <h1 className="title">log in</h1>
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
        value={password}
        onChange={e => setPassword(e.target.value)}
      />
      <button type="submit" className="btn primary" disabled={busy || !enabled}>
        log in
      </button>
      <p className="login-status" aria-live="polite">
        {status}
      </p>
    </form>
  );
}

export function LogoutButton() {
  async function logout() {
    await api("/api/session", { method: "DELETE" }).catch(() => {});
    window.location.href = "/login";
  }
  return (
    <button type="button" className="btn" onClick={logout}>
      log out
    </button>
  );
}
