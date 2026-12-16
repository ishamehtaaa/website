import type { Metadata } from "next";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { requireViewer } from "@/server/auth";
import { listIngredientNames, listRecipes, type RecipeWorkFilter } from "@/server/recipes";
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
  await requireViewer("owner", "/recipes");
  const filters = await searchParams;
  const query = filterValue(filters.q);
  const ingredient = filterValue(filters.ingredient);
  const work = quickFilters.find(filter => filter.value === filters.work)?.value || undefined;
  const filtered = Boolean(query || ingredient || work);
  const recipes = listRecipes(query, ingredient, work);
  const ingredientNames = listIngredientNames();
  function filterHref(value: "" | RecipeWorkFilter) {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (ingredient) params.set("ingredient", ingredient);
    if (value) params.set("work", value);
    return params.size ? `/recipes?${params}` : "/recipes";
  }

  return (
    <div className="recipes-page shell">
      <TopBar title="recipes"><Link className="btn" href="/recipes/ingredients">Manage ingredients</Link></TopBar>
      <main>
        <div className="recipes-header">
          <h2>Recipe collection</h2>
          <p>{recipes.length} {recipes.length === 1 ? "recipe" : "recipes"}{filtered && " found"}</p>
        </div>
        <form action="/recipes" method="get" className="recipe-filters">
          {work && <input type="hidden" name="work" value={work} />}
          <label>
            Recipe name
            <input type="search" name="q" defaultValue={query} placeholder="e.g. roasted potatoes" maxLength={100} />
          </label>
          <label>
            Ingredient
            <input type="search" name="ingredient" list="recipe-ingredients" defaultValue={ingredient} placeholder="e.g. olive oil" maxLength={100} />
          </label>
          <datalist id="recipe-ingredients">
            {ingredientNames.map(name => <option key={name} value={name} />)}
          </datalist>
          <button type="submit" className="btn">Find recipes</button>
        </form>
        <nav className="recipe-quick-filters" aria-label="Recipe completeness">
          {quickFilters.map(({ value, label }) => (
            <Link key={value} className="btn" href={filterHref(value)}
              aria-current={value === (work ?? "") ? "page" : undefined}>{label}</Link>
          ))}
          {(query || ingredient) && <Link className="textlink" href="/recipes">Clear filters</Link>}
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
        ) : <p className="recipe-empty">{filtered ? "No recipes match these filters." : "No recipes have been imported yet."}</p>}
      </main>
    </div>
  );
}
