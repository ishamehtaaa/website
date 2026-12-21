"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import { submitOnModEnter, useArmed } from "@/lib/hooks";
import { Markup } from "@/lib/markup";
import { downscale } from "@/lib/photos";
import { slugify } from "@/lib/slug";
import { POST_KINDS, POST_PLACES, PROJECT_STATUSES, type PostKind, type ProjectStatus } from "@/lib/types";
import type { PostView } from "@/server/posts";
import { postImageUrl } from "./picture";

// Writing a thought or a project, optionally to a picture that sits above
// it. The link follows the title until you change it yourself. A project
// also gets a status and an optional link out (repo, demo, paper).

const imageIn = (data: DataTransfer) => Array.from(data.files).find(f => f.type.startsWith("image/"));

export function PostEditor({ kind: startKind, post }: { kind: PostKind; post?: PostView }) {
  const router = useRouter();
  const [kind, setKind] = useState<PostKind>(post?.kind ?? startKind);
  const [status, setStatus] = useState<ProjectStatus>(post?.status ?? "ongoing");
  const [projectLink, setProjectLink] = useState(post?.link ?? "");
  const [title, setTitle] = useState(post?.title ?? "");
  const [slug, setSlug] = useState(post?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(!!post);
  const [body, setBody] = useState(post?.body ?? "");
  const [published, setPublished] = useState(post ? post.publishedAt !== null : false);
  // undefined: the picture is as saved; null: taken away; a data URL: a new one
  const [image, setImage] = useState<string | null | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useArmed<true>();
  const [error, setError] = useState("");

  const link = slugEdited ? slug : slugify(title);
  const picture = image === undefined ? (post?.hasImage ? postImageUrl(post) : null) : image;

  async function pick(file: File | undefined) {
    if (!file) return;
    setPicking(true);
    setError("");
    const dataUrl = await downscale(file, 1600);
    setPicking(false);
    if (dataUrl) setImage(dataUrl);
    else setError("couldn’t read that picture");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = { kind, status, link: projectLink, title, slug: link, body, published, image };
      type Saved = { kind: PostKind; slug: string };
      const saved = post
        ? await api<Saved>(`/api/posts/${post.id}`, { method: "PUT", body: data })
        : await api<Saved>("/api/posts", { body: data });
      router.replace(`${POST_PLACES[saved.kind].path}/${saved.slug}`);
      router.refresh();
    } catch (err) {
      setBusy(false);
      setError(errorMessage(err, "couldn’t save that"));
    }
  }

  async function remove() {
    if (!post) return;
    if (!armed) return setArmed(true);
    setBusy(true);
    try {
      await api(`/api/posts/${post.id}`, { method: "DELETE" });
      router.replace(POST_PLACES[post.kind].path);
      router.refresh();
    } catch (err) {
      setBusy(false);
      setError(errorMessage(err, "couldn’t delete that"));
    }
  }

  return (
    <form
      className="thought-editor form"
      onSubmit={save}
      onKeyDown={submitOnModEnter}
      // a pasted or dropped image becomes the picture; pasted text pastes as usual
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
      <div className="thought-picture-field">
        {picture && <img className="thought-picture" src={picture} alt="" />}
        <div className="thought-picture-actions">
          <button type="button" className="btn" disabled={picking} onClick={() => fileInput.current?.click()}>
            {picking ? "reading…" : picture ? "change picture" : "+ picture"}
          </button>
          {!picture && !picking && <span className="thought-picture-hint">or paste or drop one in</span>}
          {picture && (
            <button type="button" className="btn" onClick={() => setImage(null)}>
              remove picture
            </button>
          )}
        </div>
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
      </div>
      <div className="tabs" role="radiogroup" aria-label="this is a">
        {POST_KINDS.map(k => (
          <button key={k} type="button" role="radio" aria-checked={k === kind} className={`tab${k === kind ? " active" : ""}`} onClick={() => setKind(k)}>
            {k}
          </button>
        ))}
      </div>
      <label>
        <span className="label">title</span>
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} required autoFocus={!post} />
      </label>
      <label>
        <span className="label">link</span>
        <span className="thought-slug">
          <span>{POST_PLACES[kind].path}/</span>
          <input
            value={link}
            onChange={e => {
              setSlugEdited(true);
              setSlug(e.target.value);
            }}
            onBlur={() => setSlug(slugify(link))}
            maxLength={120}
            placeholder="from-the-title"
          />
        </span>
      </label>
      {kind === "project" && (
        <div className="post-project-fields">
          <label>
            <span className="label">status</span>
            <select value={status} onChange={e => setStatus(e.target.value as ProjectStatus)}>
              {PROJECT_STATUSES.map(s => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">link (optional)</span>
            <input type="url" value={projectLink} onChange={e => setProjectLink(e.target.value)} maxLength={2000} placeholder="https://github.com/…" />
          </label>
        </div>
      )}
      <div>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={!preview} className={`tab${preview ? "" : " active"}`} onClick={() => setPreview(false)}>
            write
          </button>
          <button type="button" role="tab" aria-selected={preview} className={`tab${preview ? " active" : ""}`} onClick={() => setPreview(true)}>
            preview
          </button>
        </div>
        {preview ? (
          <div className="thought-body thought-preview">
            {body.trim() ? <Markup text={body} /> : <p className="thought-empty">nothing written yet</p>}
          </div>
        ) : (
          <textarea value={body} onChange={e => setBody(e.target.value)} rows={18} placeholder="write something…" />
        )}
        <p className="thought-hint">
          # heading · **bold** · *italic* · [link](https://…) · - list · &gt; quote · ![alt](image url)
        </p>
      </div>
      <label className="check">
        <input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} />
        published
      </label>
      {error && <p className="thought-error" role="alert">{error}</p>}
      <div className="thought-actions">
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? "saving…" : "save"}
        </button>
        <Link className="btn" href={post ? `${POST_PLACES[post.kind].path}/${post.slug}` : POST_PLACES[startKind].path}>
          cancel
        </Link>
        {post && (
          <button type="button" className={`btn thought-delete${armed ? " armed" : ""}`} disabled={busy} onClick={remove}>
            {armed ? "tap again to delete" : "delete"}
          </button>
        )}
      </div>
    </form>
  );
}
