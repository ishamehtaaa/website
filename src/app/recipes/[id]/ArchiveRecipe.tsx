"use client";

import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useSave } from "@/lib/hooks";

export function ArchiveRecipe({ id, archived }: { id: string; archived: boolean }) {
  const router = useRouter();
  const { busy, error, save } = useSave();

  const toggle = () =>
    save(archived ? "couldn’t restore the recipe." : "couldn’t archive the recipe.", async () => {
      await api(`/api/recipes/${id}`, { method: "PATCH", body: { archived: !archived } });
      router.refresh();
    }, { stays: true });

  return (
    <>
      <button type="button" className="btn" disabled={busy} onClick={toggle}>
        {busy ? (archived ? "restoring…" : "archiving…") : (archived ? "restore recipe" : "archive recipe")}
      </button>
      {error && <p className="err" role="alert">{error}</p>}
    </>
  );
}
