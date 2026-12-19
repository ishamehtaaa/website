"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import { Markup } from "@/lib/markup";
import { downscale } from "@/lib/photos";
import { slugify } from "@/lib/slug";
import type { Thought } from "@/server/thoughts";
import { thoughtImageUrl } from "./picture";

// Writing a thought, optionally to a picture that sits above it. The link
// follows the title until you change it yourself.

const imageIn = (data: DataTransfer) => Array.from(data.files).find(f => f.type.startsWith("image/"));

export function ThoughtEditor({ post }: { post?: Thought }) {
  const router = useRouter();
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
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState("");

  // an armed delete that isn't confirmed quietly disarms
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);

  const link = slugEdited ? slug : slugify(title);
  const picture = image === undefined ? (post?.hasImage ? thoughtImageUrl(post) : null) : image;

  async function pick(file: File | undefined) {
    if (!file) return;
    setPicking(true);
    setError("");
    const dataUrl = await downscale(file, 1600);
    setPicking(false);
    if (dataUrl) setImage(dataUrl);
    else setError("couldn’t read that picture");
  }

  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = { title, slug: link, body, published, image };
      const { slug: saved } = post
        ? await api<{ slug: string }>(`/api/thoughts/${post.id}`, { method: "PUT", body: data })
        : await api<{ slug: string }>("/api/thoughts", { body: data });
      router.replace(`/thoughts/${saved}`);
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
      await api(`/api/thoughts/${post.id}`, { method: "DELETE" });
      router.replace("/thoughts");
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
      onKeyDown={e => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(e);
      }}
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
      <label>
        <span className="label">title</span>
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} required autoFocus={!post} />
      </label>
      <label>
        <span className="label">link</span>
        <span className="thought-slug">
          <span>/thoughts/</span>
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
        <Link className="btn" href={post ? `/thoughts/${post.slug}` : "/thoughts"}>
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
