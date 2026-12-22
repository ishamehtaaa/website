import { LocalDate } from "@/components/LocalDate";
import type { PostView } from "@/server/posts";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "long", timeStyle: "short" };

// When a post went up, to the minute; a draft shows when I last touched it.
// A project also says how it's going, and when it last had an update.
export function PostMeta({ post, draftNote = "draft" }: { post: PostView; draftNote?: string }) {
  return (
    <p className="thought-meta">
      {post.status && (
        <>
          <span className={`chip status-${post.status}`}>{post.status}</span>{" "}
        </>
      )}
      {post.publishedAt ? (
        <LocalDate value={post.publishedAt} options={WHEN} />
      ) : (
        <>
          <span className="chip accent">{draftNote}</span> edited <LocalDate value={post.updatedAt} options={WHEN} />
        </>
      )}
      {post.lastUpdateAt && (
        <>
          {" · updated "}
          <LocalDate value={post.lastUpdateAt} options={{ dateStyle: "medium" }} />
        </>
      )}
    </p>
  );
}
