import { formatAmount, inferServings, ingredientName, parseIngredientLine } from "../../scripts/recipe-measurements.mjs";
import { recipeSourceUrl, type RecipeDraft, type RecipeDraftRow } from "./recipe-draft";

export const maxRecipePaste = 40_000;
const sectionNames = {
  ingredients: /^(?:ingredients?|what you(?:'ll| will) need)$/i,
  method: /^(?:instructions?|directions?|method|preparation|steps|how to make(?: it)?)$/i,
  notes: /^(?:recipe )?notes?$/i,
  ignore: /^(?:nutrition(?:al information| facts)?|equipment|keywords?)$/i,
};
const timeFields = { prep: "prepMinutes", cook: "cookMinutes", total: "totalMinutes" } as const;
const normalizedNames = new Map([
  ["white mushrooms", "mushrooms"], ["veggie broth", "vegetable broth"],
  ["brown rice noodles", "rice noodles"],
  ["turmeric root", "turmeric"], ["ginger root", "ginger"],
]);

function minutes(text: string) {
  let total = 0;
  for (const [, amount, unit] of text.matchAll(/(\d+)\s*(hours?|hrs?|h\b|minutes?|mins?|m\b)/gi)) {
    total += Number(amount) * (unit.toLowerCase().startsWith("h") ? 60 : 1);
  }
  return total > 0 && total <= 10_080 ? total : undefined;
}

// "2 cups flour, sifted", split into its amount, unit, words and plain name
export function draftIngredient(text: string): Extract<RecipeDraftRow, { kind: "ingredient" }> {
  const sizedCan = /^(\d+(?:\.\d+)?)\s*(oz|g|ml)\s+can(?:\s+of)?\s+(.+?)(?:\s+about\s+(.+))?$/i.exec(text);
  const line = sizedCan
    ? `1 can ${sizedCan[3]} (${sizedCan[1]} ${sizedCan[2]}${sizedCan[4] ? `, about ${sizedCan[4]}` : ""} per can)`
    : text.replace(/^(?:about|approximately)\s+(?=[\d¼½¾⅐-⅞])/iu, "");
  const parsed = parseIngredientLine(line);
  const description = parsed?.description ?? line;
  const main = description
    .replace(/^(?:a\s+(?:good\s+)?handful|a pinch)\s+of\s+/i, "")
    .replace(/^(?:(?:fresh|raw|sliced|diced|uncooked)\s+)+/i, "")
    .split(/\s+(?:or|and|with|peeled|soaked|uncooked|of choice|if needed|for garnish)\b/i, 1)[0];
  const sharedSeed = /^(\w+) or \w+ seeds\b/i.exec(description);
  const name = ingredientName(sharedSeed ? `${sharedSeed[1]} seeds` : main);
  return {
    kind: "ingredient",
    name: name ? normalizedNames.get(name) ?? name : "",
    quantity: parsed ? formatAmount(parsed.amount, parsed.amountMax) : "",
    unit: parsed?.unit ?? "",
    description,
  };
}

export function parseRecipePaste(text: string): RecipeDraft {
  const draft: RecipeDraft = { title: "", servings: null, sourceUrl: "", details: {}, lines: [] };
  const notes: string[] = [];
  let section: keyof typeof sectionNames | undefined;
  for (const raw of text.split(/\r\n?|\n/u)) {
    const markdown = /^(#{1,6})\s+/u.exec(raw.trim());
    const listed = /^\s*(?:[-*+•▪◦]|\d+[.)])\s+/u.test(raw);
    const line = raw.trim().replace(/^#{1,6}\s+|^(?:[-*+•▪◦]|\d+[.)])\s+/u, "")
      .replace(/^\*\*(.+)\*\*$/u, "$1")
      .replace(/(?<=\p{L})\(/gu, " (").replace(/(?<=[\p{L})])\.{2,}$/u, ".").trim();
    if (!line) continue;

    const link = /https?:\/\/[^\s<>]+/iu.exec(line);
    if (link && (link.index === 0 || /^(?:source|original(?: recipe)?|recipe url)\s*:/i.test(line)
      || (draft.title && line.slice(0, link.index).trim().replace(/[:.]+$/u, "") === draft.title))) {
      const url = recipeSourceUrl(link[0].replace(/[).,\]]+$/u, ""));
      if (url && !draft.sourceUrl) draft.sourceUrl = url.href;
      continue;
    }

    const label = line.replace(/:$/u, "").trim();
    const next = (Object.keys(sectionNames) as (keyof typeof sectionNames)[]).find(key => sectionNames[key].test(label));
    if (next) {
      section = next;
      if (next === "ingredients" || next === "method") {
        draft.lines.push({ kind: "heading", text: next === "ingredients" ? "Ingredients" : "Method" });
      }
      continue;
    }

    if (!section) {
      const servings = /^(?:servings|yield)\s*:\s*(\d{1,3})(?:\s+servings?)?$/i.exec(line);
      const count = servings ? Number(servings[1]) : inferServings([{ kind: "heading", text: line }]);
      if (count) {
        draft.servings = count;
        continue;
      }
      const time = /^(prep|cook|total)\s*time\s*:?\s*(.+)$/i.exec(line);
      if (time) {
        const value = minutes(time[2]);
        if (value) draft.details[timeFields[time[1].toLowerCase() as keyof typeof timeFields]] = value;
        continue;
      }
      const author = /^(?:author\s*:\s*|by\s+)(.+)$/i.exec(line)?.[1];
      if (author) {
        draft.details.author = author;
        continue;
      }
      if (!draft.title && !/^(?:cuisine|course|diet|difficulty|calories)\s*:/i.test(line)) {
        draft.title = markdown ? label : line.split(/(?<!\d)\.\s+(?=\p{Lu})/u, 1)[0];
      }
      continue;
    }

    if (section === "ignore") continue;
    if (section === "notes") {
      if (!/^nutritional values based on\b/i.test(line)) notes.push(line);
      continue;
    }
    if (!listed && (markdown || (line.endsWith(":") && line.length < 100))) {
      draft.lines.push({ kind: "subheading", text: label });
    } else {
      draft.lines.push(section === "ingredients" ? draftIngredient(line) : { kind: "step", text: line });
    }
  }
  if (notes.length) draft.details.notes = notes.join("\n");
  if (!draft.title) throw new Error("Put the recipe name on the first line.");
  if (!draft.lines.some(row => row.kind === "ingredient" || row.kind === "step")) {
    throw new Error("Add an Ingredients or Instructions heading above the recipe text.");
  }
  if (draft.lines.length > 250) throw new Error("Enter up to 250 recipe rows.");
  return draft;
}
