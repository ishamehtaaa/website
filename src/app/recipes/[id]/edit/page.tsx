import { notFound } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { getRecipe, listIngredientNames } from "@/server/recipes";
import { RecipeEditor } from "../../RecipeEditor";
import "../../recipes.css";

export default async function EditRecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireViewer("owner", `/recipes/${encodeURIComponent(id)}/edit`);
  const recipe = getRecipe(id);
  if (!recipe) notFound();

  return (
    <div className="recipes-page shell">
      <TopBar friends={recipe.archivedAt === null && "parent"} title="edit" parent={{ href: `/recipes/${id}`, label: "recipe" }} />
      <main className="column">
        <RecipeEditor key={recipe.revision} recipe={recipe} ingredientNames={listIngredientNames()} />
      </main>
    </div>
  );
}
