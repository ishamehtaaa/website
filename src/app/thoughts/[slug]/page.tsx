import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LocalDate } from "@/components/LocalDate";
import { TopBar } from "@/components/TopBar";
import { excerpt, Markup } from "@/lib/markup";
import { isOwner } from "@/server/auth";
import { getThought } from "@/server/thoughts";
import "../thoughts.css";

type Props = { params: Promise<{ slug: string }> };

// a draft is a 404 to everyone but me
async function visibleThought(slug: string) {
  const post = getThought(slug);
  if (!post || (post.publishedAt === null && !(await isOwner()))) return null;
  return post;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await visibleThought((await params).slug);
  if (!post) return { title: "not found" };
  return {
    title: post.title,
    description: excerpt(post.body) || undefined,
    robots: post.publishedAt ? undefined : { index: false, follow: false },
  };
}

export default async function ThoughtPage({ params }: Props) {
  const post = await visibleThought((await params).slug);
  if (!post) notFound();
  const owner = await isOwner();

  return (
    <div className="thoughts-page shell">
      <TopBar title={post.title} parent={{ href: "/thoughts", label: "thoughts" }}>
        {owner && (
          <Link className="btn" href={`/thoughts/${post.slug}/edit`}>
            edit
          </Link>
        )}
      </TopBar>
      <main>
        <article className="thought">
          <h2 className="thought-title">{post.title}</h2>
          <p className="thought-meta">
            {post.publishedAt ? <LocalDate value={post.publishedAt} options={{ dateStyle: "long" }} /> : <span className="chip accent">draft: only you can see this</span>}
          </p>
          <div className="thought-body">
            <Markup text={post.body} />
          </div>
        </article>
      </main>
    </div>
  );
}
