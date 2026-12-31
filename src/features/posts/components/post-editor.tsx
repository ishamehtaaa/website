"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { Tabs } from "@/components/tabs";
import { api } from "@/lib/api";
import { submitOnModEnter, useSave } from "@/lib/hooks";
import { Markup } from "@/lib/markup";
import { slugify } from "@/lib/slug";
import { POST_PLACES, PROJECT_STATUSES, type PostKind, type ProjectStatus } from "@/lib/types";
import { okToLeave, useUnsaved } from "@/lib/unsaved";
import type { PostView } from "@/features/posts/server/posts";
import { PictureField, usePictures } from "./pictures";

// Writing a thought or a project, optionally to pictures that sit above
// it. The link follows the title until you change it yourself. A project
// also gets a status and an optional link out (repo, demo, paper).

export function PostEditor({ kind, post }: { kind: PostKind; post?: PostView }) {
  const router = useRouter();
  const { path } = POST_PLACES[kind];
  const [status, setStatus] = useState<ProjectStatus>(post?.status ?? "ongoing");
  const [projectLink, setProjectLink] = useState(post?.link ?? "");
  const [title, setTitle] = useState(post?.title ?? "");
  const [slug, setSlug] = useState(post?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(!!post);
  const [body, setBody] = useState(post?.body ?? "");
  const [published, setPublished] = useState(post ? post.publishedAt !== null : false);
  const pictures = usePictures(post?.pictures);
  const [view, setView] = useState<"write" | "preview">("write");
  const { busy, error, save } = useSave();

  const now = JSON.stringify([status, projectLink, title, body, published, pictures.ids, slugEdited && slug]);
  const [opened] = useState(now);
  useUnsaved(now !== opened && !busy);

  const link = slugEdited ? slug : slugify(title);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pictures.uploading) return;
    save("couldn’t save that", async () => {
      const data = { kind, status, link: projectLink, title, slug: link, body, published, pictures: pictures.ids };
      const saved = await api<{ slug: string }>(post ? `/api/posts/${post.id}` : "/api/posts", { method: post ? "PUT" : "POST", body: data });
      router.replace(`${path}/${saved.slug}`);
      router.refresh();
    });
  }

  const remove = () =>
    save("couldn’t delete that", async () => {
      await api(`/api/posts/${post!.id}`, { method: "DELETE" });
      router.replace(path);
      router.refresh();
    });

  return (
    <form
      className="post-editor column form"
      onSubmit={submit}
      onKeyDown={submitOnModEnter}
      {...pictures.formProps}
    >
      <PictureField pictures={pictures} />
      <label>
        <span className="label">title</span>
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} required autoFocus={!post} />
      </label>
      <label>
        <span className="label">link</span>
        <span className="post-slug">
          <span>{path}/</span>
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
            <span className="label">project link (optional)</span>
            <input type="url" value={projectLink} onChange={e => setProjectLink(e.target.value)} maxLength={2000} placeholder="https://github.com/…" />
          </label>
        </div>
      )}
      <div>
        <Tabs label="body" options={["write", "preview"]} value={view} onPick={setView} />
        {view === "preview" ? (
          <div className="post-body post-preview">
            {body.trim() ? <Markup text={body} /> : <p className="note">nothing written yet</p>}
          </div>
        ) : (
          <textarea value={body} onChange={e => setBody(e.target.value)} rows={18} placeholder="write something…" />
        )}
        <p className="hint">
          # heading · **bold** · *italic* · [link](https://…) · - list · &gt; quote · ![alt](image url)
        </p>
      </div>
      <label className="check">
        <input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} />
        published
      </label>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="form-actions stick">
        <button type="submit" className="btn primary plank" disabled={busy || pictures.uploading > 0}>
          {busy ? "saving…" : "save"}
        </button>
        <Link className="btn" onNavigate={e => !okToLeave() && e.preventDefault()} href={post ? `${path}/${post.slug}` : path}>
          cancel
        </Link>
        {post && (
          <ConfirmButton disabled={busy} onConfirm={remove} />
        )}
      </div>
    </form>
  );
}
