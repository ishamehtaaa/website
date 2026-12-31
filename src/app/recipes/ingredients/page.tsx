import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { listIngredientNames } from "@/server/recipes";
import { IngredientManager } from "./IngredientManager";
import "../recipes.css";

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
