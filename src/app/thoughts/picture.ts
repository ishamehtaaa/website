// Where a post's picture lives. The version changes on every save, so a
// replaced picture is fetched fresh while an unchanged one stays cached.
export const postImageUrl = (post: { id: number; updatedAt: string }) =>
  `/api/posts/${post.id}/image?v=${encodeURIComponent(post.updatedAt)}`;

export const updateImageUrl = (update: { id: number; updatedAt: string }) =>
  `/api/updates/${update.id}/image?v=${encodeURIComponent(update.updatedAt)}`;
