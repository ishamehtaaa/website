import { LocalDate } from "@/components/LocalDate";
import type { Thought } from "@/server/thoughts";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "long", timeStyle: "short" };

// When a thought went up, to the minute; a draft shows when I last touched it.
export function ThoughtMeta({ post, draftNote = "draft" }: { post: Thought; draftNote?: string }) {
  return (
    <p className="thought-meta">
      {post.publishedAt ? (
        <LocalDate value={post.publishedAt} options={WHEN} />
      ) : (
        <>
          <span className="chip accent">{draftNote}</span> edited <LocalDate value={post.updatedAt} options={WHEN} />
        </>
      )}
    </p>
  );
}
