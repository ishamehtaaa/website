import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Out } from "@/components/out";
import { TopBar } from "@/components/top-bar";
import { excerpt, Markup } from "@/lib/markup";
import { cx } from "@/lib/text";
import { POST_PLACES, type PostKind } from "@/lib/types";
import { isOwner, requireViewer } from "@/server/auth";
import { getPost, listPosts, listUpdates } from "@/features/posts/server/posts";
import { PictureGrid, pictureUrl } from "./picture-grid";
import { PostEditor } from "./post-editor";
import { PostMeta } from "./post-meta";
import { PostUpdates } from "./post-updates";
import "@/features/posts/posts.css";

// The pages for a kind of post, shared by /thoughts and /projects. Each
// route file there just says which kind it is.

type SlugProps = { params: Promise<{ slug: string }> };

// projects keep every button quiet (.quiet in globals.css)
const pageClass = (kind: PostKind, draft = false) =>
  cx("posts-page shell", kind === "project" && "quiet", draft && "draft");

function PostExcerpt({ body }: { body: string }) {
  const text = excerpt(body);
  return text && <p className="r-excerpt">{text}</p>;
}

export async function PostList({ kind }: { kind: PostKind }) {
  const owner = await isOwner();
  const posts = listPosts(kind, owner);
  const { path, plural, add, empty } = POST_PLACES[kind];

  return (
    <div className={pageClass(kind)}>
      <TopBar title={plural}>
        {owner && (
          <Link className="btn primary towel add" href={`${path}/new`}>
            {add}
          </Link>
        )}
      </TopBar>
      <main>
        {posts.length ? (
          <ul className="rows">
            {posts.map(post => (
              <li key={post.id} className={post.publishedAt ? "entry" : "entry draft"}>
                <Link href={`${path}/${post.slug}`} className={post.pictures.length ? "row with-picture" : "row"}>
                  <div className="post-words">
                    <h2 className="r-title">{post.title}</h2>
                    <PostMeta post={post} className="r-meta" />
                    <PostExcerpt body={post.body} />
                  </div>
                  {post.pictures.length > 0 && <img className="post-thumb" src={pictureUrl(post.pictures[0])} alt="" loading="lazy" />}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">{empty}</p>
        )}
      </main>
      {owner && (
        <Link className="btn primary towel addbar" href={`${path}/new`}>
          {add}
        </Link>
      )}
    </div>
  );
}

// a draft is a 404 to everyone but me
// Metadata and page content share one lookup per render.
const visiblePost = cache(async (kind: PostKind, slug: string) => {
  const post = getPost(kind, slug);
  if (!post || (post.publishedAt === null && !(await isOwner()))) return null;
  return post;
});

export const postMetadata =
  (kind: PostKind) =>
  async ({ params }: SlugProps): Promise<Metadata> => {
    const post = await visiblePost(kind, (await params).slug);
    if (!post) return { title: "not found" };
    return {
      title: post.title,
      description: excerpt(post.body) || undefined,
      robots: post.publishedAt ? undefined : { index: false, follow: false },
    };
  };

export const PostPage = (kind: PostKind) =>
  async function PostPage({ params }: SlugProps) {
    const post = await visiblePost(kind, (await params).slug);
    if (!post) notFound();
    const owner = await isOwner();
    const { path, plural } = POST_PLACES[kind];

    return (
      <div className={pageClass(kind, !post.publishedAt)}>
        <TopBar title={post.title} parent={{ href: path, label: plural }} friends={post.publishedAt !== null}>
          {owner && (
            <Link className="btn" href={`${path}/${post.slug}/edit`}>
              edit
            </Link>
          )}
        </TopBar>
        <main>
          <article className="column">
            <PostMeta post={post} className="meta" draftNote="unpublished, only you can see it" />
            {post.link && (
              <p className="post-link">
                <Out href={post.link}>{post.link.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")} ↗</Out>
              </p>
            )}
            <PictureGrid ids={post.pictures} />
            <div className="post-body">
              <Markup text={post.body} />
            </div>
            <PostUpdates postId={post.id} updates={listUpdates(post.id)} owner={owner} />
          </article>
        </main>
      </div>
    );
  };

export const NewPostPage = (kind: PostKind) =>
  async function NewPostPage() {
    const { path, plural } = POST_PLACES[kind];
    await requireViewer("owner", `${path}/new`);
    return (
      <div className={pageClass(kind)}>
        <TopBar friends="parent" title="new" parent={{ href: path, label: plural }} />
        <main>
          <PostEditor kind={kind} />
        </main>
      </div>
    );
  };

export const EditPostPage = (kind: PostKind) =>
  async function EditPostPage({ params }: SlugProps) {
    const { slug } = await params;
    const { path } = POST_PLACES[kind];
    await requireViewer("owner", `${path}/${encodeURIComponent(slug)}/edit`);
    const post = getPost(kind, slug);
    if (!post) notFound();

    return (
      <div className={pageClass(kind)}>
        <TopBar friends={post.publishedAt !== null && "parent"} title="edit" parent={{ href: `${path}/${post.slug}`, label: kind }} />
        <main>
          <PostEditor key={post.updatedAt} kind={kind} post={post} />
        </main>
      </div>
    );
  };
