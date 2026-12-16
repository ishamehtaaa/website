import Link from "next/link";
import { notFound } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { getRecipe } from "@/server/recipes";
import { RecipeBody } from "./RecipeBody";
import "../recipes.css";

export default async function RecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireViewer("owner", `/recipes/${encodeURIComponent(id)}`);
  const recipe = getRecipe(id);
  if (!recipe) notFound();

  return (
    <div className="recipes-page shell">
      <TopBar title="recipe" parent={{ href: "/recipes", label: "recipes" }}>
        <Link className="btn" href={`/recipes/${recipe.id}/edit`}>Edit recipe</Link>
      </TopBar>
      <main className="recipe-detail">
        <Link className="textlink" href="/recipes">All recipes</Link>
        <article>
          <h2>{recipe.title}</h2>
          <RecipeBody key={recipe.revision} lines={recipe.lines} baseServings={recipe.servings} />
          {!recipe.hasMethod && <p className="recipe-source-note">See the original post for cooking directions.</p>}
          <p className="recipe-source"><a className="textlink" href={recipe.sourceUrl}>Original Instagram post</a></p>
        </article>
      </main>
    </div>
  );
}
