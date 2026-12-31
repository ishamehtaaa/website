"use client";

import { useShare } from "@/components/friend-link";

// Mine is the friend link, so whoever gets it can open the recipe.
export function ShareRecipe({ id }: { id: string }) {
  const share = useShare();
  return <button type="button" className="btn" onClick={() => share(`/recipes/${encodeURIComponent(id)}`)}>share</button>;
}
