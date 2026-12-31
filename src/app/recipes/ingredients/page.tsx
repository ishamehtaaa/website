import { TopBar } from "@/components/top-bar";
import { requireViewer } from "@/server/auth";
import { listIngredientNames } from "@/features/recipes/server/recipes";
import { IngredientManager } from "@/features/recipes/components/ingredient-manager";
import "@/features/recipes/recipes.css";

export default async function IngredientsPage() {
  await requireViewer("owner", "/recipes/ingredients");
  return (
    <div className="recipes-page shell">
      <TopBar friends="parent" title="ingredients" parent={{ href: "/recipes", label: "recipes" }} />
      <main className="column">
        <IngredientManager names={listIngredientNames()} />
      </main>
    </div>
  );
}
