import { ingredientKey } from "../../scripts/recipe-measurements.mjs";

export const maxIngredientFilters = 10;
export const maxIngredientLength = 100;

export function recipeIngredientTerms(value: string | string[] | undefined) {
  const input = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(input.map(term => ingredientKey(term.slice(0, maxIngredientLength))).filter(Boolean))]
    .slice(0, maxIngredientFilters);
}
