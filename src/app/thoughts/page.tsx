import type { Metadata } from "next";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { excerpt } from "@/lib/markup";
import { isOwner } from "@/server/auth";
import { listThoughts } from "@/server/thoughts";
import { thoughtImageUrl } from "./picture";
import { ThoughtMeta } from "./ThoughtMeta";
import "./thoughts.css";

export const metadata: Metadata = { title: "thoughts" };

export default async function ThoughtsPage() {
  const owner = await isOwner();
  const thoughts = listThoughts(owner);

  return (
    <div className="thoughts-page shell">
      <TopBar title="thoughts">
        {owner && (
          <Link className="btn primary" href="/thoughts/new">
            + write
          </Link>
        )}
      </TopBar>
      <main>
        {thoughts.length ? (
          <ul className="thought-list">
            {thoughts.map(post => (
              <li key={post.id}>
                <Link href={`/thoughts/${post.slug}`} className={post.hasImage ? "with-picture" : undefined}>
                  <div>
                    <h2>{post.title}</h2>
                    <ThoughtMeta post={post} />
                    {excerpt(post.body) && <p className="thought-excerpt">{excerpt(post.body)}</p>}
                  </div>
                  {post.hasImage && <img className="thought-thumb" src={thoughtImageUrl(post)} alt="" loading="lazy" />}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="thought-empty">nothing here yet</p>
        )}
      </main>
    </div>
  );
}
