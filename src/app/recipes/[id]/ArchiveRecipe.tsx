"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorMessage } from "@/lib/api";

export function ArchiveRecipe({ id, archived }: { id: string; archived: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function toggleArchive() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/recipes/${id}`, { method: "PATCH", body: { archived: !archived } });
      router.refresh();
    } catch (err) {
      setError(errorMessage(err, archived ? "Couldn’t restore the recipe." : "Couldn’t archive the recipe."));
      setBusy(false);
    }
  }

  return (
    <div className="recipe-archive-action">
      {archived && <span className="recipe-archive-label">Archived</span>}
      <button type="button" className="btn" disabled={busy} onClick={toggleArchive}>
        {busy ? (archived ? "Restoring…" : "Archiving…") : (archived ? "Restore recipe" : "Archive recipe")}
      </button>
      {error && <p className="recipe-error" role="alert">{error}</p>}
    </div>
  );
}
