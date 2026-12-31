import Link from "next/link";
import { notFound } from "next/navigation";
import { TopBar } from "@/components/top-bar";
import { recipeSourceUrl, recipeTimeFields } from "@/features/recipes/lib/recipe-draft";
import { requireApp } from "@/server/auth";
import { getRecipe } from "@/features/recipes/server/recipes";
import { ArchiveRecipe } from "@/features/recipes/components/archive-recipe";
import { RecipeBody } from "@/features/recipes/components/recipe-body";
import { ShareRecipe } from "@/features/recipes/components/share-recipe";
import "@/features/recipes/recipes.css";

export default async function RecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const who = await requireApp("recipes", `/recipes/${encodeURIComponent(id)}`);
  const owner = who === "owner";
  const recipe = getRecipe(id);
  if (!recipe || (recipe.archivedAt !== null && !owner)) notFound();
  const archived = recipe.archivedAt !== null;
  const collectionHref = archived ? "/recipes?view=archived" : "/recipes";

  const source = recipeSourceUrl(recipe.sourceUrl);
  const instagram = source && /^(?:www\.)?instagram\.com$/i.test(source.hostname);
  const times = recipeTimeFields.flatMap(({ key, label }) => {
    const minutes = recipe.details?.[key];
    return minutes ? [`${label.replace(" time", "").toLowerCase()} ${minutes} min`] : [];
  });
  const details = [archived && "archived", recipe.details?.author, ...times].filter(Boolean).join(" · ");

  return (
    <div className="recipes-page shell">
      <TopBar title={recipe.title} parent={{ href: collectionHref, label: archived ? "archive" : "recipes" }} friends={!archived}>
        {owner && <Link className="btn" href={`/recipes/${recipe.id}/edit`}>edit</Link>}
      </TopBar>
      <main className="recipe column">
        {details && <p className="meta">{details}</p>}
        <RecipeBody key={recipe.revision} lines={recipe.lines} baseServings={recipe.servings} archived={archived} />
        {recipe.details?.notes && <>
          <h2 className="shead">notes</h2>
          <p className="recipe-notes">{recipe.details.notes}</p>
        </>}
        {source && <p className="recipe-source">
          {!recipe.hasMethod && <>see the original {instagram ? "post" : "recipe"} for directions: </>}
          <a className="textlink" href={source.href}>{instagram ? "original Instagram post" : "original recipe"}</a>
        </p>}
        {(!archived || owner) && (
          <div className="form-actions">
            {!archived && <ShareRecipe id={recipe.id} />}
            {owner && <ArchiveRecipe key={String(archived)} id={recipe.id} archived={archived} />}
          </div>
        )}
      </main>
    </div>
  );
}
