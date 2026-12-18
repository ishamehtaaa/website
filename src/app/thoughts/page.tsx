import type { Metadata } from "next";
import Link from "next/link";
import { LocalDate } from "@/components/LocalDate";
import { TopBar } from "@/components/TopBar";
import { excerpt } from "@/lib/markup";
import { isOwner } from "@/server/auth";
import { listThoughts } from "@/server/thoughts";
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
                <Link href={`/thoughts/${post.slug}`}>
                  <h2>{post.title}</h2>
                  <p className="thought-meta">
                    {post.publishedAt ? <LocalDate value={post.publishedAt} options={{ dateStyle: "long" }} /> : <span className="chip accent">draft</span>}
                  </p>
                  {excerpt(post.body) && <p className="thought-excerpt">{excerpt(post.body)}</p>}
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
