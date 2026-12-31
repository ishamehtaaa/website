import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { listIngredientNames } from "@/server/recipes";
import { PasteRecipe } from "./PasteRecipe";
import "../recipes.css";

export const metadata: Metadata = {
  title: "paste recipe",
  robots: { index: false, follow: false },
};

export default async function PasteRecipePage() {
  await requireViewer("owner", "/recipes/paste");
  return (
    <div className="recipes-page shell">
      <TopBar friends="parent" title="paste recipe" parent={{ href: "/recipes", label: "recipes" }} />
      <main className="column">
        <PasteRecipe ingredientNames={listIngredientNames()} />
      </main>
    </div>
  );
}
