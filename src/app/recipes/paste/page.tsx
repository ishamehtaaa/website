import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { listIngredientNames } from "@/server/recipes";
import { PasteRecipe } from "./PasteRecipe";
import "../recipes.css";

export const metadata: Metadata = {
  title: "Paste recipe",
  robots: { index: false, follow: false },
};

export default async function PasteRecipePage() {
  await requireViewer("owner", "/recipes/paste");
  return (
    <div className="recipes-page shell">
      <TopBar title="paste recipe" parent={{ href: "/recipes", label: "recipes" }} />
      <main className="recipe-edit">
        <PasteRecipe ingredientNames={listIngredientNames()} />
      </main>
    </div>
  );
}
