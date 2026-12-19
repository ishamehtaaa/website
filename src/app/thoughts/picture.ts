// Where a thought's picture lives. The version changes on every save, so a
// replaced picture is fetched fresh while an unchanged one stays cached.
export const thoughtImageUrl = (post: { id: number; updatedAt: string }) =>
  `/api/thoughts/${post.id}/image?v=${encodeURIComponent(post.updatedAt)}`;
