"use client";

import { flash } from "@/components/Flash";

export function ShareRecipe({ id }: { id: string }) {
  async function copyRecipe() {
    const url = new URL(`/recipes/${encodeURIComponent(id)}`, window.location.origin);
    try {
      await navigator.clipboard.writeText(url.href);
      flash("recipe link copied");
    } catch {
      flash("couldn’t copy the link. use the recipe URL in your address bar.");
    }
  }

  return <button type="button" className="btn" onClick={copyRecipe}>share</button>;
}
