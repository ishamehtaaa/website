"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import { Markup } from "@/lib/markup";
import { slugify } from "@/lib/slug";
import type { Post } from "@/db/schema";

// Writing a thought. The link follows the title until you change it yourself.

export function ThoughtEditor({ post }: { post?: Post }) {
  const router = useRouter();
  const [title, setTitle] = useState(post?.title ?? "");
  const [slug, setSlug] = useState(post?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(!!post);
  const [body, setBody] = useState(post?.body ?? "");
  const [published, setPublished] = useState(post ? post.publishedAt !== null : false);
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

  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = { title, slug: link, body, published };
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
    >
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
        published (anyone can read it; unticked, it’s a draft only you can see)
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
