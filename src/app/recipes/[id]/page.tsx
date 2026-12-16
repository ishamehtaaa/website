import Link from "next/link";
import { notFound } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { recipeSourceUrl, recipeTimeFields } from "@/lib/recipe-draft";
import { requireViewer } from "@/server/auth";
import { getRecipe } from "@/server/recipes";
import { ArchiveRecipe } from "./ArchiveRecipe";
import { RecipeBody } from "./RecipeBody";
import { ShareRecipe } from "./ShareRecipe";
import "../recipes.css";

export default async function RecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const who = await requireViewer("friend", `/recipes/${encodeURIComponent(id)}`);
  const owner = who === "owner";
  const recipe = getRecipe(id);
  if (!recipe || (recipe.archivedAt !== null && !owner)) notFound();
  const archived = recipe.archivedAt !== null;
  const collectionHref = archived ? "/recipes?view=archived" : "/recipes";

  const source = recipeSourceUrl(recipe.sourceUrl);
  const instagram = source && /^(?:www\.)?instagram\.com$/i.test(source.hostname);
  const times = recipeTimeFields.flatMap(({ key, label }) => {
    const minutes = recipe.details?.[key];
    return minutes ? [`${label.replace(" time", "")} ${minutes} min`] : [];
  });
  const details = [recipe.details?.author, ...times].filter(Boolean).join(" · ");

  return (
    <div className="recipes-page shell">
      <TopBar title={recipe.title} parent={{ href: collectionHref, label: archived ? "archive" : "recipes" }}>
        {owner && <Link className="btn" href={`/recipes/${recipe.id}/edit`}>Edit recipe</Link>}
      </TopBar>
      <main className="recipe-detail">
        <div className="recipe-detail-actions">
          <Link className="textlink" href={collectionHref}>{archived ? "Back to archive" : "All recipes"}</Link>
          <div className="recipe-detail-actions">
            {!archived && <ShareRecipe id={recipe.id} />}
            {owner && <ArchiveRecipe key={String(archived)} id={recipe.id} archived={archived} />}
          </div>
        </div>
        <article>
          <h2>{recipe.title}</h2>
          {details && <p className="recipe-metadata">{details}</p>}
          <RecipeBody key={recipe.revision} lines={recipe.lines} baseServings={recipe.servings} archived={archived} />
          {recipe.details?.notes && <>
            <h3>Notes</h3>
            <p className="recipe-notes">{recipe.details.notes}</p>
          </>}
          {!recipe.hasMethod && source && <p className="recipe-source-note">See the original {instagram ? "post" : "recipe"} for directions.</p>}
          {source && <p className="recipe-source">
            <a className="textlink" href={source.href}>{instagram ? "Original Instagram post" : "Original recipe"}</a>
          </p>}
        </article>
      </main>
    </div>
  );
}
