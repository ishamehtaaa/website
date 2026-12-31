export type RecipeDraftRow =
  | { kind: "ingredient"; name: string; quantity: string; unit: string; description: string }
  | { kind: "heading" | "subheading" | "step"; text: string };

export type RecipeDetails = {
  author?: string;
  prepMinutes?: number;
  cookMinutes?: number;
  totalMinutes?: number;
  notes?: string;
};

export const recipeTimeFields = [
  { key: "prepMinutes", label: "Prep time" },
  { key: "cookMinutes", label: "Cook time" },
  { key: "totalMinutes", label: "Total time" },
] as const;

export type RecipeDraft = {
  title: string;
  servings: number | null;
  sourceUrl: string;
  details: RecipeDetails;
  lines: RecipeDraftRow[];
};

export function recipeSourceUrl(input: string) {
  try {
    const url = new URL(input);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return url;
  } catch {
    return null;
  }
  return null;
}
