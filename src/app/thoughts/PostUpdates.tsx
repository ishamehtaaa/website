"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { LocalDate } from "@/components/LocalDate";
import { api, errorMessage } from "@/lib/api";
import { submitOnModEnter, useArmed } from "@/lib/hooks";
import { Markup } from "@/lib/markup";
import type { UpdateView } from "@/server/posts";
import { PictureGrid } from "./PictureGrid";
import { PictureField, usePictures } from "./Pictures";

// A post's updates, newest first, under the post itself. I can add,
// edit and delete them right here; everyone else just reads.

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "long", timeStyle: "short" };

export function PostUpdates({ postId, updates, owner }: { postId: number; updates: UpdateView[]; owner: boolean }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  if (!updates.length && !owner) return null;

  return (
    <section className="post-updates">
      <div className="post-updates-head">
        <h2 className="shead">
          updates {updates.length > 0 && <span>{updates.length}</span>}
        </h2>
        {owner && !adding && (
          <button type="button" className="btn primary" onClick={() => setAdding(true)}>
            + update
          </button>
        )}
      </div>
      {adding && <UpdateForm postId={postId} onDone={() => setAdding(false)} />}
      {updates.length ? (
        <ol className="update-list">
          {updates.map(u => (
            <li key={u.id}>
              {editing === u.id ? (
                <UpdateForm key={u.updatedAt} update={u} onDone={() => setEditing(null)} />
              ) : (
                <>
                  <p className="post-meta">
                    <LocalDate value={u.createdAt} options={WHEN} />
                    {owner && (
                      <button type="button" className="textlink" onClick={() => setEditing(u.id)}>
                        edit
                      </button>
                    )}
                  </p>
                  {u.body && (
                    <div className="thought-body">
                      <Markup text={u.body} />
                    </div>
                  )}
                  <PictureGrid ids={u.pictures} />
                </>
              )}
            </li>
          ))}
        </ol>
      ) : (
        !adding && <p className="note">no updates yet</p>
      )}
    </section>
  );
}

// Writing a new update (postId) or changing one (update).
function UpdateForm({ postId, update, onDone }: { postId?: number; update?: UpdateView; onDone: () => void }) {
  const router = useRouter();
  const [body, setBody] = useState(update?.body ?? "");
  const pictures = usePictures(update?.pictures);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useArmed<true>();
  const [error, setError] = useState("");

  async function run(work: () => Promise<unknown>, failed: string) {
    setBusy(true);
    setError("");
    try {
      await work();
      router.refresh();
      onDone();
    } catch (err) {
      setError(errorMessage(err, failed));
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (busy || pictures.uploading) return;
    const data = { body, pictures: pictures.ids };
    run(
      () => (update ? api(`/api/updates/${update.id}`, { method: "PUT", body: data }) : api(`/api/posts/${postId}/updates`, { body: data })),
      "couldn’t save that",
    );
  }

  function remove() {
    if (!update || busy) return;
    if (!armed) return setArmed(true);
    run(() => api(`/api/updates/${update.id}`, { method: "DELETE" }), "couldn’t delete that");
  }

  return (
    <form
      className="update-form form"
      onSubmit={save}
      onKeyDown={submitOnModEnter}
      {...pictures.formProps}
    >
      <textarea value={body} onChange={e => setBody(e.target.value)} rows={6} placeholder="what’s new?" aria-label="what’s new" autoFocus />
      <PictureField pictures={pictures} />
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={busy || pictures.uploading > 0}>
          {busy ? "saving…" : update ? "save" : "post update"}
        </button>
        <button type="button" className="btn" onClick={onDone}>
          cancel
        </button>
        {update && (
          <button type="button" className={`btn del${armed ? " armed" : ""}`} disabled={busy} onClick={remove}>
            {armed ? "delete?" : "delete"}
          </button>
        )}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
    </form>
  );
}
