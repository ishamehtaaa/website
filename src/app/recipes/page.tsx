import type { Metadata } from "next";
import Link from "next/link";
import { TopBar } from "@/components/top-bar";
import { plural } from "@/lib/text";
import { requireApp } from "@/server/auth";
import { listRecipes, type RecipeWorkFilter } from "@/features/recipes/server/recipes";
import { RecipeSearch } from "@/features/recipes/components/recipe-search";
import "@/features/recipes/recipes.css";

export const metadata: Metadata = {
  title: "recipes",
  robots: { index: false, follow: false },
};

type Search = Record<string, string | string[] | undefined>;
const filterValue = (value: Search[string]) => typeof value === "string" ? value.trim().slice(0, 100) : "";
// for finding the ones I still have to fix up
const quickFilters = [
  { value: "", label: "all" },
  { value: "needs-work", label: "needs work" },
  { value: "no-ingredients", label: "no ingredients" },
  { value: "no-directions", label: "no directions" },
] as const satisfies readonly { value: "" | RecipeWorkFilter; label: string }[];

export default async function RecipesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const who = await requireApp("recipes");
  const owner = who === "owner";
  const filters = await searchParams;
  const query = filterValue(filters.q);
  const work = (owner && quickFilters.find(filter => filter.value === filters.work)?.value) || undefined;
  const archived = owner && filters.view === "archived";
  const filtered = Boolean(query || work);
  const recipes = listRecipes(query, work, archived);
  const clearHref = archived ? "/recipes?view=archived" : "/recipes";

  function filterHref(value: "" | RecipeWorkFilter, archiveView = archived) {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (value) params.set("work", value);
    if (archiveView) params.set("view", "archived");
    return params.size ? `/recipes?${params}` : "/recipes";
  }

  return (
    <div className="recipes-page shell">
      <TopBar friends={!archived} title={archived ? "archive" : "recipes"} parent={archived ? { href: "/recipes", label: "recipes" } : undefined}>
        {owner && <Link className="btn primary towel" href="/recipes/paste">paste recipe</Link>}
      </TopBar>
      <main>
        <RecipeSearch query={query} work={work} archived={archived} />
        <div className="recipe-views">
          <nav className="tabs" aria-label="recipe completeness">
            {owner && quickFilters.map(({ value, label }) => {
              const current = value === (work ?? "");
              return (
                <Link key={value} className="tab" href={filterHref(value)}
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
          {filtered ? query ? `nothing found for “${query}”.` : "no recipes match this." : archived ? "no archived recipes yet." : "no recipes yet."}
        </p>}
      </main>
    </div>
  );
}
