import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { excerpt, Markup } from "@/lib/markup";
import { POST_PLACES, type PostKind } from "@/lib/types";
import { isOwner, requireViewer } from "@/server/auth";
import { getPost, listPosts, listUpdates } from "@/server/posts";
import { postImageUrl } from "./picture";
import { PostEditor } from "./PostEditor";
import { PostMeta } from "./PostMeta";
import { ProjectUpdates } from "./ProjectUpdates";
import "./thoughts.css";

// The pages for a kind of post, shared by /thoughts and /projects. Each
// route file there just says which kind it is.

type SlugProps = { params: Promise<{ slug: string }> };

// projects keep every button quiet (.quiet in globals.css)
const pageClass = (kind: PostKind, draft = false) =>
  ["thoughts-page shell", kind === "project" && "quiet", draft && "draft"].filter(Boolean).join(" ");

const empty: Record<PostKind, string> = { thought: "nothing here yet", project: "no projects up yet" };

export async function PostList({ kind }: { kind: PostKind }) {
  const owner = await isOwner();
  const posts = listPosts(kind, owner);
  const { path, plural } = POST_PLACES[kind];

  return (
    <div className={pageClass(kind)}>
      <TopBar title={plural}>
        {owner && (
          <Link className="btn primary add" href={`${path}/new`}>
            + write
          </Link>
        )}
      </TopBar>
      <main>
        {posts.length ? (
          <ul className="rows">
            {posts.map(post => (
              <li key={post.id} className={post.publishedAt ? "entry" : "entry draft"}>
                <Link href={`${path}/${post.slug}`} className={post.hasImage ? "row with-picture" : "row"}>
                  <div className="post-words">
                    <h2 className="r-title">{post.title}</h2>
                    <PostMeta post={post} className="r-meta" />
                    {excerpt(post.body) && <p className="r-excerpt">{excerpt(post.body)}</p>}
                  </div>
                  {post.hasImage && <img className="thought-thumb" src={postImageUrl(post)} alt="" loading="lazy" />}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">{empty[kind]}</p>
        )}
      </main>
      {owner && (
        <Link className="btn primary addbar" href={`${path}/new`}>
          + write
        </Link>
      )}
    </div>
  );
}

// a draft is a 404 to everyone but me
async function visiblePost(kind: PostKind, params: SlugProps["params"]) {
  const post = getPost(kind, (await params).slug);
  if (!post || (post.publishedAt === null && !(await isOwner()))) return null;
  return post;
}

export const postMetadata =
  (kind: PostKind) =>
  async ({ params }: SlugProps): Promise<Metadata> => {
    const post = await visiblePost(kind, params);
    if (!post) return { title: "not found" };
    return {
      title: post.title,
      description: excerpt(post.body) || undefined,
      robots: post.publishedAt ? undefined : { index: false, follow: false },
    };
  };

export const PostPage = (kind: PostKind) =>
  async function PostPage({ params }: SlugProps) {
    const post = await visiblePost(kind, params);
    if (!post) notFound();
    const owner = await isOwner();
    const { path, plural } = POST_PLACES[kind];

    return (
      <div className={pageClass(kind, !post.publishedAt)}>
        <TopBar title={post.title} parent={{ href: path, label: plural }}>
          {owner && (
            <Link className="btn" href={`${path}/${post.slug}/edit`}>
              edit
            </Link>
          )}
        </TopBar>
        <main>
          <article className="column">
            <PostMeta post={post} className="post-meta" draftNote="unpublished, only you can see it" />
            {post.link && (
              <p className="post-link">
                <a href={post.link} target="_blank" rel="noopener noreferrer">
                  {post.link.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")} ↗
                </a>
              </p>
            )}
            {post.hasImage && <img className="thought-picture" src={postImageUrl(post)} alt="" />}
            <div className="thought-body">
              <Markup text={post.body} />
            </div>
            {post.kind === "project" && <ProjectUpdates postId={post.id} updates={listUpdates(post.id)} owner={owner} />}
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
        <TopBar title="new" parent={{ href: path, label: plural }} />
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
        <TopBar title="edit" parent={{ href: `${path}/${post.slug}`, label: kind }} />
        <main>
          <PostEditor key={post.updatedAt} kind={kind} post={post} />
        </main>
      </div>
    );
  };
