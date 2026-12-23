"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";

export function IngredientManager({ names }: { names: string[] }) {
  const router = useRouter();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api<{ name: string }>("/api/recipes/ingredients", { body: { from, to } });
      setMessage(`“${from}” now filters under “${result.name}”.`);
      setFrom("");
      setTo("");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err, "couldn’t update the ingredient name."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="form">
      <fieldset disabled={busy} className="recipe-fields">
        <p className="note">choose an existing name to combine entries, or type a new name to rename an ingredient across your recipes. cooking descriptions stay the same.</p>
        <label>
          <span className="label">current name</span>
          <select value={from} onChange={event => setFrom(event.target.value)} required>
            <option value="">choose an ingredient</option>
            {names.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label>
          <span className="label">name to keep</span>
          <input list="ingredient-names" value={to} maxLength={120} onChange={event => setTo(event.target.value)} required />
        </label>
        <datalist id="ingredient-names">
          {names.map(name => <option key={name} value={name} />)}
        </datalist>
        {error && <p role="alert" className="err">{error}</p>}
        {message && <p role="status" className="note">{message}</p>}
        <div className="form-actions">
          <button type="submit" className="btn primary">{busy ? "saving…" : "save ingredient name"}</button>
        </div>
      </fieldset>
    </form>
  );
}
