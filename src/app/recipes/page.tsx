import type { Metadata } from "next";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { recipeIngredientTerms } from "@/lib/recipe-filters";
import { plural } from "@/lib/text";
import { requireViewer } from "@/server/auth";
import { listIngredientNames, listRecipes, type RecipeWorkFilter } from "@/server/recipes";
import { IngredientFilters } from "./IngredientFilters";
import "./recipes.css";

export const metadata: Metadata = {
  title: "recipes",
  robots: { index: false, follow: false },
};

type Search = Record<string, string | string[] | undefined>;
const filterValue = (value: Search[string]) => typeof value === "string" ? value.trim().slice(0, 100) : "";
const quickFilters = [
  { value: "", label: "all" },
  { value: "needs-work", label: "needs work" },
  { value: "no-ingredients", label: "no ingredients" },
  { value: "no-directions", label: "no directions" },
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
      <TopBar title={archived ? "archive" : "recipes"} parent={archived ? { href: "/recipes", label: "recipes" } : undefined}>
        {owner && <Link className="btn primary" href="/recipes/paste">paste recipe</Link>}
      </TopBar>
      <main>
        <form action="/recipes" method="get" className="form recipe-search">
          {work && <input type="hidden" name="work" value={work} />}
          {archived && <input type="hidden" name="view" value="archived" />}
          <label>
            <span className="label">recipe name</span>
            <input type="search" name="q" defaultValue={query} placeholder="e.g. roasted potatoes" maxLength={100} />
          </label>
          <IngredientFilters key={JSON.stringify(ingredients)} initial={ingredients} names={ingredientNames} />
          <button type="submit" className="btn">find recipes</button>
        </form>
        <div className="recipe-views">
          <nav className="tabs" aria-label="recipe completeness">
            {quickFilters.map(({ value, label }) => {
              const current = value === (work ?? "");
              return (
                <Link key={value} className={current ? "tab active" : "tab"} href={filterHref(value)}
                  aria-current={current ? "page" : undefined}>{label}</Link>
              );
            })}
            {filtered && <Link className="tab clear" href={clearHref}>clear filters</Link>}
          </nav>
          <p className="recipe-count">
            <span>{plural(recipes.length, "recipe")}{filtered && " found"}</span>
            {owner && <>
              <Link className="textlink" href="/recipes/ingredients">manage ingredients</Link>
              <Link className="textlink" href={filterHref(work ?? "", !archived)}>
                {archived ? "back to recipes" : "view archive"}
              </Link>
            </>}
          </p>
        </div>
        {recipes.length ? (
          <ul className="rows">
            {recipes.map(recipe => (
              <li key={recipe.id} className="entry">
                <Link className="row" href={`/recipes/${recipe.id}`}>
                  <h2 className="r-title">{recipe.title}</h2>
                  <span className="r-meta">
                    {recipe.ingredientCount ? plural(recipe.ingredientCount, "ingredient") : "no ingredients"}
                    {!recipe.hasMethod && " · no directions"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="note">
          {filtered ? "no recipes match these filters." : archived ? "no archived recipes yet." : "no recipes yet."}
        </p>}
      </main>
    </div>
  );
}
