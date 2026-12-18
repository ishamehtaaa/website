import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { getThought } from "@/server/thoughts";
import { ThoughtEditor } from "../../ThoughtEditor";
import "../../thoughts.css";

export const metadata: Metadata = { title: "edit thought", robots: { index: false, follow: false } };

export default async function EditThoughtPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireViewer("owner", `/thoughts/${encodeURIComponent(slug)}/edit`);
  const post = getThought(slug);
  if (!post) notFound();

  return (
    <div className="thoughts-page shell">
      <TopBar title="edit" parent={{ href: `/thoughts/${post.slug}`, label: "thought" }} />
      <main>
        <ThoughtEditor key={post.updatedAt} post={post} />
      </main>
    </div>
  );
}
