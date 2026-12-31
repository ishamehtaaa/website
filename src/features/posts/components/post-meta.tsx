import { LocalDate } from "@/components/local-date";
import type { PostView } from "@/features/posts/server/posts";
import { Status, type SunAt } from "@/components/sun";
import type { ProjectStatus } from "@/lib/types";

// a project through its day
const AT: Record<ProjectStatus, SunAt> = { ongoing: "rise", paused: "cloud", done: "set" };

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "long", timeStyle: "short" };

// When a post went up, to the minute; a draft is before dawn and shows when I
// last touched it. A project also says how it's going (a little sun through
// its day). Either says when it last had an update.
export function PostMeta({ post, draftNote = "unpublished", className }: { post: PostView; draftNote?: string; className: string }) {
  return (
    <p className={className}>
      {post.publishedAt ? (
        <>
          {post.status && (
            <>
              <Status at={AT[post.status]}>{post.status}</Status>
              {" · "}
            </>
          )}
          <LocalDate value={post.publishedAt} options={WHEN} />
        </>
      ) : (
        <span className="post-unpublished">
          <Status at="night">{draftNote}</Status>
          {post.status && ` · ${post.status}`}, edited <LocalDate value={post.updatedAt} options={WHEN} />
        </span>
      )}
      {post.lastUpdateAt && (
        <>
          {" · updated "}
          <LocalDate value={post.lastUpdateAt} options={{ dateStyle: "medium", timeStyle: "short" }} />
        </>
      )}
    </p>
  );
}
