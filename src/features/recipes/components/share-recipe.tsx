"use client";

import { flash } from "@/components/flash";
import { copyText } from "@/components/share-link";

export function ShareRecipe({ id }: { id: string }) {
  async function share() {
    const copied = await copyText(`${window.location.origin}/recipes/${encodeURIComponent(id)}`);
    flash(copied ? "recipe link copied" : "couldn’t copy the link. use the recipe URL in your address bar.");
  }

  return <button type="button" className="btn" onClick={share}>share</button>;
}
