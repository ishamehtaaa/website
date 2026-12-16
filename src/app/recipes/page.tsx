import type { Metadata } from "next";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { recipeIngredientTerms } from "@/lib/recipe-filters";
import { requireViewer } from "@/server/auth";
import { listIngredientNames, listRecipes, type RecipeWorkFilter } from "@/server/recipes";
import { IngredientFilters } from "./IngredientFilters";
import "./recipes.css";

export const metadata: Metadata = {
  title: "Recipes",
  robots: { index: false, follow: false },
};

type Search = Record<string, string | string[] | undefined>;
const filterValue = (value: Search[string]) => typeof value === "string" ? value.trim().slice(0, 100) : "";
const quickFilters = [
  { value: "", label: "All recipes" },
  { value: "needs-work", label: "Needs work" },
  { value: "no-ingredients", label: "No ingredients" },
  { value: "no-directions", label: "No directions" },
] as const satisfies readonly { value: "" | RecipeWorkFilter; label: string }[];

export default async function RecipesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const who = await requireViewer("friend", "/recipes");
  const owner = who === "owner";
  const filters = await searchParams;
  const query = filterValue(filters.q);
  const ingredients = recipeIngredientTerms(filters.ingredient);
  const work = quickFilters.find(filter => filter.value === filters.work)?.value || undefined;
  const archived = owner && filters.view === "archived";
  const filtered = Boolean(query || ingredients.length || work);
  const recipes = listRecipes(query, ingredients, work, archived);
  const ingredientNames = listIngredientNames();
  const clearHref = archived ? "/recipes?view=archived" : "/recipes";

  function filterHref(value: "" | RecipeWorkFilter, archiveView = archived) {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    for (const ingredient of ingredients) params.append("ingredient", ingredient);
    if (value) params.set("work", value);
    if (archiveView) params.set("view", "archived");
    return params.size ? `/recipes?${params}` : "/recipes";
  }

  return (
    <div className="recipes-page shell">
      <TopBar title="recipes">
        {owner && <>
          <Link className="btn" href="/recipes/ingredients">Manage ingredients</Link>
          <Link className="btn primary" href="/recipes/paste">Paste recipe</Link>
        </>}
      </TopBar>
      <main>
        <div className="recipes-header">
          <h2>{archived ? "Archived recipes" : "Recipe collection"}</h2>
          <div className="recipes-header-actions">
            <p>{recipes.length} {recipes.length === 1 ? "recipe" : "recipes"}{filtered && " found"}</p>
            {owner && (
              <Link className="btn" href={filterHref(work ?? "", !archived)}>
                {archived ? "Recipe collection" : "View archive"}
              </Link>
            )}
          </div>
        </div>
        <form action="/recipes" method="get" className="recipe-filters">
          {work && <input type="hidden" name="work" value={work} />}
          {archived && <input type="hidden" name="view" value="archived" />}
          <label>
            Recipe name
            <input type="search" name="q" defaultValue={query} placeholder="e.g. roasted potatoes" maxLength={100} />
          </label>
          <IngredientFilters key={JSON.stringify(ingredients)} initial={ingredients} names={ingredientNames} />
          <button type="submit" className="btn">Find recipes</button>
        </form>
        <nav className="recipe-quick-filters" aria-label="Recipe completeness">
          {quickFilters.map(({ value, label }) => (
            <Link key={value} className="btn" href={filterHref(value)}
              aria-current={value === (work ?? "") ? "page" : undefined}>
              {archived && value === "" ? "All archived" : label}
            </Link>
          ))}
          {filtered && <Link className="textlink" href={clearHref}>Clear filters</Link>}
        </nav>
        {recipes.length ? (
          <ul className="recipe-grid">
            {recipes.map(recipe => (
              <li key={recipe.id}>
                <Link className="recipe-card" href={`/recipes/${recipe.id}`}>
                  <h3>{recipe.title}</h3>
                  <div className="recipe-card-meta">
                    <span>{recipe.ingredientCount
                      ? `${recipe.ingredientCount} ${recipe.ingredientCount === 1 ? "ingredient" : "ingredients"}`
                      : "No ingredients"}</span>
                    {!recipe.hasMethod && <span>No directions</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="recipe-empty">
          {filtered ? "No recipes match these filters." : archived ? "No archived recipes yet." : "No recipes in the collection."}
        </p>}
      </main>
    </div>
  );
}
