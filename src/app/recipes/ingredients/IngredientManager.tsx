"use client";

import Link from "next/link";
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
      setError(errorMessage(err, "Couldn’t update the ingredient name."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="recipe-edit-form recipe-ingredient-manager">
      <fieldset disabled={busy}>
        <h2>Standardize ingredient names</h2>
        <p>Choose an existing name to combine entries, or type a new name to rename an ingredient across your recipes. Cooking descriptions stay the same.</p>
        <label>Current name
          <select value={from} onChange={event => setFrom(event.target.value)} required>
            <option value="">Choose an ingredient</option>
            {names.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label>Name to keep
          <input list="ingredient-names" value={to} maxLength={120} onChange={event => setTo(event.target.value)} required />
        </label>
        <datalist id="ingredient-names">
          {names.map(name => <option key={name} value={name} />)}
        </datalist>
        {error && <p role="alert" className="recipe-error">{error}</p>}
        {message && <p role="status">{message}</p>}
        <div className="recipe-edit-actions">
          <button type="submit" className="btn primary">{busy ? "Saving…" : "Save ingredient name"}</button>
          <Link className="btn" href="/recipes">All recipes</Link>
        </div>
      </fieldset>
    </form>
  );
}
