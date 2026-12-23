"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { LocalDate } from "@/components/LocalDate";
import { api, errorMessage } from "@/lib/api";
import { submitOnModEnter, useArmed } from "@/lib/hooks";
import { Markup } from "@/lib/markup";
import { downscale } from "@/lib/photos";
import type { UpdateView } from "@/server/posts";
import { updateImageUrl } from "./picture";

// A project's updates, newest first, under the project itself. I can add,
// edit and delete them right here; everyone else just reads.

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "long" };
const imageIn = (data: DataTransfer) => Array.from(data.files).find(f => f.type.startsWith("image/"));

export function ProjectUpdates({ postId, updates, owner }: { postId: number; updates: UpdateView[]; owner: boolean }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  if (!updates.length && !owner) return null;

  return (
    <section className="project-updates">
      <div className="project-updates-head">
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
                  {u.hasImage && <img className="thought-picture" src={updateImageUrl(u)} alt="" loading="lazy" />}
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
  // undefined: the picture is as saved; null: taken away; a data URL: a new one
  const [image, setImage] = useState<string | null | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useArmed<true>();
  const [error, setError] = useState("");
  const picture = image === undefined ? (update?.hasImage ? updateImageUrl(update) : null) : image;

  async function pick(file: File | undefined) {
    if (!file) return;
    setPicking(true);
    setError("");
    const dataUrl = await downscale(file, 1600);
    setPicking(false);
    if (dataUrl) setImage(dataUrl);
    else setError("couldn’t read that picture");
  }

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
    if (busy) return;
    const data = { body, image };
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
      onPaste={e => {
        const file = imageIn(e.clipboardData);
        if (!file) return;
        e.preventDefault();
        pick(file);
      }}
      onDragOver={e => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={e => {
        const file = imageIn(e.dataTransfer);
        if (!file) return;
        e.preventDefault();
        pick(file);
      }}
    >
      <textarea value={body} onChange={e => setBody(e.target.value)} rows={6} placeholder="what’s new?" aria-label="what’s new" autoFocus />
      {picture && <img className="thought-picture" src={picture} alt="" />}
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={busy || picking}>
          {busy ? "saving…" : update ? "save" : "post update"}
        </button>
        <button type="button" className="btn" disabled={picking} onClick={() => fileInput.current?.click()}>
          {picking ? "reading…" : picture ? "change picture" : "+ picture"}
        </button>
        {picture && (
          <button type="button" className="btn" onClick={() => setImage(null)}>
            remove picture
          </button>
        )}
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
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={e => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </form>
  );
}
