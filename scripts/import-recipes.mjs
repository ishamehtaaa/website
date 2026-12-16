import Database from "better-sqlite3";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { inferServings, ingredientKey, parseIngredientLine } from "./recipe-measurements.mjs";

const quantity = /^(?:about\s+|approx\.?\s+|~\s*)?(?:\d+\/\d+|\d+(?:[.,]\d+)?|[¼-¾⅐-⅞])+(?:(?:\s*(?:[–—-]|to)\s*|\s+)(?:\d+\/\d+|\d+(?:[.,]\d+)?|[¼-¾⅐-⅞])+)?\s*/iu;
const measurement = /^(?:(?:cups?|tablespoons?|teaspoons?|tbsp?s?|tsps?|ounces?|oz|pounds?|lbs?|kilograms?|kg|grams?|g|ml|liters?|litres?|cloves?|pinch(?:es)?|handfuls?|cans?|packages?|bags?|blocks?|bunch(?:es)?|heads?|pieces?|sheets?|slices?)(?:\s+of)?\.?(?=\s|$)\s*)+/iu;
const leadingDetail = /^(?:(?:very|small|medium|large|extra-large|freshly|finely|roughly|thinly|chopped|minced|grated|ground)\s+)+/iu;
const aliases = new Map([
  ["carrots", "carrot"], ["eggs", "egg"], ["lemons", "lemon"], ["limes", "lime"],
  ["onions", "onion"], ["shallots", "shallot"], ["potatoes", "potato"],
  ["tomatoes", "tomato"], ["cucumbers", "cucumber"], ["scallions", "scallion"],
  ["spring onion", "scallion"], ["spring onions", "scallion"], ["green onions", "scallion"],
  ["bell peppers", "bell pepper"], ["garlic cloves", "garlic"], ["garlic clove", "garlic"],
  ["extra virgin olive oil", "olive oil"], ["extra-virgin olive oil", "olive oil"],
  ["kosher salt", "salt"], ["sea salt", "salt"], ["table salt", "salt"],
]);

function ingredientName(line) {
  const name = line.toLowerCase()
    .replace(quantity, "")
    .replace(/^\([^)]*\)\s*/u, "")
    .replace(measurement, "")
    .replace(leadingDetail, "")
    .replace(measurement, "")
    .split(/[,;(]|\s+(?:for serving|to taste|as needed|of your choice)\b/u, 1)[0]
    .replace(/^(?:(?:zest|juice) (?:and (?:zest|juice) )?of\s+)/u, "")
    .replace(quantity, "")
    .replace(/\s+/gu, " ")
    .trim().replace(/[.:]+$/u, "");
  if (!/^\p{L}/u.test(name) || name.length > 80) return null;
  return ingredientKey(aliases.get(name) ?? name);
}

function parseRecipe(markdown) {
  const lines = [];
  const ingredientRows = [];
  let hasMethod = false;
  for (const [position, line] of markdown.split(/\r?\n/).entries()) {
    const match = /^(### |## |-\s+|\d+\.\s+)(.+)$/u.exec(line);
    if (!match) {
      if (line.trim() && !line.startsWith("# ")) throw new Error("Unexpected recipe line format");
      continue;
    }
    const [, marker, escaped] = match;
    const text = escaped.replace(/\\([\\*_`\[\]])/gu, "$1").replaceAll("&lt;", "<");
    if (marker.startsWith("-")) {
      ingredientRows.push({ position, text, name: ingredientName(text) });
    } else {
      const kind = marker === "## " ? "heading" : marker === "### " ? "subheading" : "step";
      if (kind === "step") hasMethod = true;
      lines.push({ position, kind, text });
    }
  }
  return { lines, ingredientRows, hasMethod };
}

const backfillOnly = process.argv.length === 3 && process.argv[2] === "--backfill";
const batches = backfillOnly ? [] : process.argv.slice(2);
if (!batches.length && !backfillOnly) {
  console.error("Usage: node scripts/import-recipes.mjs <extractor-output> [...] | --backfill");
  process.exit(2);
}

const dbPath = process.env.DB_PATH || path.join(process.cwd(), "data", "site.db");
mkdirSync(path.dirname(dbPath), { recursive: true });
const sqlite = new Database(dbPath);
try {
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  if (!sqlite.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'ingredient_aliases'").get()) {
    // The deployed app applies migrations on startup. A fresh local database
    // also supports importing before the dev server has been started.
    const { drizzle } = await import("drizzle-orm/better-sqlite3");
    const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
    migrate(drizzle(sqlite), { migrationsFolder: path.join(process.cwd(), "drizzle") });
  }

  const insertRecipe = sqlite.prepare(
    "INSERT INTO recipes (id, title, source_url, lines, has_method, servings) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
  );
  const insertIngredient = sqlite.prepare("INSERT INTO ingredients (name) VALUES (?) ON CONFLICT(name) DO NOTHING");
  const findIngredient = sqlite.prepare("SELECT id FROM ingredients WHERE name = ?");
  const findAlias = sqlite.prepare("SELECT ingredient_id AS id FROM ingredient_aliases WHERE name = ?");
  const linkIngredient = sqlite.prepare(
    `INSERT INTO recipe_ingredients
       (recipe_id, ingredient_id, position, line, amount, amount_max, unit, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  sqlite.transaction(() => {
    const setMeasurement = sqlite.prepare(`UPDATE recipe_ingredients
      SET amount = ?, amount_max = ?, unit = ?, description = ? WHERE recipe_id = ? AND position = ?`);
    const unstructured = sqlite.prepare(`SELECT recipe_id, position, line FROM recipe_ingredients
      JOIN recipes ON recipes.id = recipe_ingredients.recipe_id
      WHERE recipe_ingredients.description IS NULL AND recipes.revision = 0`).all();
    for (const row of unstructured) {
      const parsed = parseIngredientLine(row.line);
      if (parsed) setMeasurement.run(parsed.amount, parsed.amountMax, parsed.unit, parsed.description, row.recipe_id, row.position);
    }
    const setServings = sqlite.prepare("UPDATE recipes SET servings = ? WHERE id = ?");
    const withoutServings = sqlite.prepare("SELECT id, lines FROM recipes WHERE servings IS NULL AND revision = 0").all();
    for (const row of withoutServings) {
      const servings = inferServings(JSON.parse(row.lines));
      if (servings !== null) setServings.run(servings, row.id);
    }
  }).immediate();

  const importBatches = sqlite.transaction(folders => {
    let added = 0;
    let existing = 0;
    for (const folder of folders) {
      const entries = JSON.parse(readFileSync(path.join(folder, "index.json"), "utf8"));
      for (const entry of entries) {
        const id = /^https:\/\/(?:www\.)?instagram\.com\/(?:p|reels?|tv)\/([\w-]+)\/?$/u.exec(entry.url)?.[1];
        if (!id || typeof entry.title !== "string" || !entry.title.trim() ||
            typeof entry.file !== "string" || path.basename(entry.file) !== entry.file || !entry.file.endsWith(".md")) {
          throw new Error("Invalid recipe index entry");
        }
        const markdown = readFileSync(path.join(folder, "Instagram Recipes", entry.file), "utf8");
        const { lines, ingredientRows, hasMethod } = parseRecipe(markdown);
        if (!insertRecipe.run(id, entry.title, entry.url, JSON.stringify(lines), Number(hasMethod), inferServings(lines)).changes) {
          existing++;
          continue;
        }
        for (const ingredient of ingredientRows) {
          let ingredientId = null;
          if (ingredient.name) {
            const alias = findAlias.get(ingredient.name);
            if (alias) {
              ingredientId = alias.id;
            } else {
              insertIngredient.run(ingredient.name);
              ingredientId = findIngredient.get(ingredient.name).id;
            }
          }
          const parsed = parseIngredientLine(ingredient.text);
          linkIngredient.run(id, ingredientId, ingredient.position, ingredient.text,
            parsed?.amount ?? null, parsed?.amountMax ?? null, parsed?.unit ?? null, parsed?.description ?? null);
        }
        added++;
      }
    }
    return { added, existing };
  });

  const { added, existing } = importBatches.immediate(batches);
  console.log('Imported %d recipes. Skipped %d existing recipes.', added, existing);
} finally {
  sqlite.close();
}
