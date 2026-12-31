"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { LocalDate } from "@/components/local-date";
import { api } from "@/lib/api";
import { submitOnModEnter, useSave } from "@/lib/hooks";
import { Markup } from "@/lib/markup";
import { okToLeave, useUnsaved } from "@/lib/unsaved";
import type { UpdateView } from "@/features/posts/server/posts";
import { PictureGrid } from "./picture-grid";
import { PictureField, usePictures } from "./pictures";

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
          <button type="button" className="btn primary towel" onClick={() => setAdding(true)}>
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
                  <p className="meta">
                    <LocalDate value={u.createdAt} options={WHEN} />
                    {owner && (
                      <button type="button" className="textlink" onClick={() => okToLeave() && setEditing(u.id)}>
                        edit
                      </button>
                    )}
                  </p>
                  {u.body && (
                    <div className="post-body">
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
  const { busy, error, save } = useSave();

  useUnsaved(!busy && (body !== (update?.body ?? "") || pictures.ids.join() !== (update?.pictures ?? []).join()));

  const change = (fail: string, work: () => Promise<unknown>) =>
    save(fail, async () => {
      await work();
      router.refresh();
      onDone();
    });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pictures.uploading) return;
    const data = { body, pictures: pictures.ids };
    change("couldn’t save that", () =>
      update ? api(`/api/updates/${update.id}`, { method: "PUT", body: data }) : api(`/api/posts/${postId}/updates`, { body: data }),
    );
  }

  return (
    <form
      className="update-form form"
      onSubmit={submit}
      onKeyDown={submitOnModEnter}
      {...pictures.formProps}
    >
      <textarea value={body} onChange={e => setBody(e.target.value)} rows={6} placeholder="what’s new?" aria-label="what’s new" autoFocus />
      <PictureField pictures={pictures} />
      <div className="form-actions">
        <button type="submit" className="btn primary bottle" disabled={busy || pictures.uploading > 0}>
          {busy ? "saving…" : update ? "save" : "post update"}
        </button>
        <button type="button" className="btn" onClick={() => okToLeave() && onDone()}>
          cancel
        </button>
        {update && (
          <ConfirmButton
            disabled={busy}
            onConfirm={() => change("couldn’t delete that", () => api(`/api/updates/${update.id}`, { method: "DELETE" }))}
          />
        )}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
    </form>
  );
}
