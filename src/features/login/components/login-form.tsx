"use client";
import { type FormEvent } from "react";
import { logout } from "@/components/side-nav-drawer";
import { api } from "@/lib/api";
import { useSave } from "@/lib/hooks";

export function LoginForm({ next, enabled }: { next: string; enabled: boolean }) {
  const { busy, error, save } = useSave();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get("password");
    save("that didn't work", async () => {
      await api("/api/session", { body: { password } });
      window.location.href = next;
    });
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
        {enabled ? error : "login isn't set up on this server"}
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
