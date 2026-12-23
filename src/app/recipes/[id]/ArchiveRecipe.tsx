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
      setError(errorMessage(err, archived ? "couldn’t restore the recipe." : "couldn’t archive the recipe."));
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn" disabled={busy} onClick={toggleArchive}>
        {busy ? (archived ? "restoring…" : "archiving…") : (archived ? "restore recipe" : "archive recipe")}
      </button>
      {error && <p className="err" role="alert">{error}</p>}
    </>
  );
}
