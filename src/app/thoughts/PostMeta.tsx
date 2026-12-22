import { LocalDate } from "@/components/LocalDate";
import type { PostView } from "@/server/posts";
import { SunMark } from "./SunMark";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "long", timeStyle: "short" };

// When a post went up, to the minute; a draft is before dawn and shows when I
// last touched it. A project also says how it's going (a little sun through
// its day), and when it last had an update.
export function PostMeta({ post, draftNote = "unpublished" }: { post: PostView; draftNote?: string }) {
  return (
    <p className="thought-meta">
      {post.publishedAt ? (
        <>
          {post.status && (
            <>
              <span className="post-stage">
                <SunMark stage={post.status} />
                {post.status}
              </span>
              {" · "}
            </>
          )}
          <LocalDate value={post.publishedAt} options={WHEN} />
        </>
      ) : (
        <span className="post-unpublished">
          <SunMark stage="draft" />
          {draftNote}
          {post.status && ` · ${post.status}`}, edited <LocalDate value={post.updatedAt} options={WHEN} />
        </span>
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
