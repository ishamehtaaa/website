"use client";

import { flash } from "@/components/Flash";

export function ShareRecipe({ id }: { id: string }) {
  async function copyRecipe() {
    const url = new URL(`/recipes/${encodeURIComponent(id)}`, window.location.origin);
    try {
      await navigator.clipboard.writeText(url.href);
      flash("Recipe link copied");
    } catch {
      flash("Couldn’t copy the link. Use the recipe URL in your address bar.");
    }
  }

  return <button type="button" className="textlink recipe-share" onClick={copyRecipe}>Share</button>;
}
