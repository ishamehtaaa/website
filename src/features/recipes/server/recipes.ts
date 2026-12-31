import "server-only";
import { and, asc, count, eq, exists, isNotNull, isNull, notExists, or, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { getDb, t, type DB } from "@/db";
import type { RecipeLine } from "@/db/schema";
import { recipeSourceUrl, recipeTimeFields, type RecipeDetails } from "@/features/recipes/lib/recipe-draft";
import { HttpError, notFound, optionalText, requiredText } from "@/server/http";
import { formatIngredient, ingredientKey, ingredientName, parseAmount, recipeUnits } from "@/features/recipes/lib/recipe-measurements.mjs";

function findIngredient(db: Pick<DB, "select">, name: string) {
  return db.select({ id: t.ingredientAliases.ingredientId }).from(t.ingredientAliases)
    .where(eq(t.ingredientAliases.name, name)).get()
    ?? db.select({ id: t.ingredients.id }).from(t.ingredients).where(eq(t.ingredients.name, name)).get();
}

export type RecipeWorkFilter = "needs-work" | "no-ingredients" | "no-directions";

const fillers = new Set(["and", "or", "with", "the", "a", "of", "in", "&", "+"]);

// What a search asks for. "lemon garlic" is two things and "olive oil" is
// one, because that's an ingredient. Commas say it outright.
function searchTerms(query: string) {
  const phrase = ingredientKey(query);
  if (!phrase) return [];
  if (phrase.includes(",")) return phrase.split(",").map(ingredientKey).filter(Boolean);
  if (findIngredient(getDb(), phrase)) return [phrase];
  const words = phrase.split(" ");
  const telling = words.filter(word => !fillers.has(word));
  return telling.length ? telling : words;
}

// A recipe is found when its name or its ingredients have every term.
export function listRecipes(query: string, work?: RecipeWorkFilter, archived = false) {
  const db = getDb();
  const searched = searchTerms(query).map(term => {
    // "lemons" finds lemon too
    const spellings = [...new Set([term, ingredientName(term) ?? term])];
    const has = (column: SQLiteColumn) => or(...spellings.map(word => sql`instr(' ' || lower(${column}), ${` ${word}`}) > 0`));
    return or(
      has(t.recipes.title),
      exists(db.select({ id: t.recipeIngredients.recipeId })
        .from(t.recipeIngredients)
        .innerJoin(t.ingredients, eq(t.ingredients.id, t.recipeIngredients.ingredientId))
        .leftJoin(t.ingredientAliases, eq(t.ingredientAliases.ingredientId, t.ingredients.id))
        .where(and(
          eq(t.recipeIngredients.recipeId, t.recipes.id),
          or(has(t.ingredients.name), has(t.ingredientAliases.name)),
        ))),
    );
  });
  const missingIngredients = notExists(db.select({ id: t.recipeIngredients.recipeId })
    .from(t.recipeIngredients).where(eq(t.recipeIngredients.recipeId, t.recipes.id)));
  const missingDirections = eq(t.recipes.hasMethod, false);
  const workCondition = work === "no-ingredients" ? missingIngredients
    : work === "no-directions" ? missingDirections
      : work === "needs-work" ? or(missingIngredients, missingDirections) : undefined;
  return db.select({
    id: t.recipes.id,
    title: t.recipes.title,
    hasMethod: t.recipes.hasMethod,
    ingredientCount: sql<number>`(${db.select({ total: count() }).from(t.recipeIngredients)
      .where(eq(t.recipeIngredients.recipeId, t.recipes.id))})`,
  }).from(t.recipes)
    .where(and(
      archived ? isNotNull(t.recipes.archivedAt) : isNull(t.recipes.archivedAt),
      ...searched,
      workCondition,
    ))
    .orderBy(asc(sql`lower(${t.recipes.title})`), asc(t.recipes.id)).all();
}

export function setRecipeArchived(id: string, archived: boolean) {
  const result = getDb().update(t.recipes)
    .set({ archivedAt: archived ? sql`coalesce(${t.recipes.archivedAt}, datetime('now'))` : null })
    .where(eq(t.recipes.id, id)).run();
  if (!result.changes) throw notFound();
}

export function listIngredientNames() {
  const db = getDb();
  return db.select({ name: t.ingredients.name }).from(t.ingredients)
    .where(exists(db.select({ id: t.recipeIngredients.recipeId }).from(t.recipeIngredients)
      .where(eq(t.recipeIngredients.ingredientId, t.ingredients.id))))
    .orderBy(asc(t.ingredients.name)).all().map(row => row.name);
}

export function getRecipe(id: string) {
  const db = getDb();
  const recipe = db.select().from(t.recipes).where(eq(t.recipes.id, id)).get();
  if (!recipe) return null;

  const ingredients = db.select({
    position: t.recipeIngredients.position,
    text: t.recipeIngredients.line,
    name: t.ingredients.name,
    amount: t.recipeIngredients.amount,
    amountMax: t.recipeIngredients.amountMax,
    unit: t.recipeIngredients.unit,
    description: t.recipeIngredients.description,
  }).from(t.recipeIngredients)
    .leftJoin(t.ingredients, eq(t.recipeIngredients.ingredientId, t.ingredients.id))
    .where(eq(t.recipeIngredients.recipeId, id)).all();

  const lines = [...recipe.lines, ...ingredients.map(row => ({ ...row, kind: "ingredient" as const }))]
    .sort((a, b) => a.position - b.position);
  return { ...recipe, lines };
}

function asObject(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "Invalid recipe row.");
  return value as Record<string, unknown>;
}

function recipeDetails(value: unknown): RecipeDetails | null {
  if (value == null) return null;
  const data = asObject(value);
  const details: RecipeDetails = {};
  const author = optionalText(data.author, 160);
  if (author) details.author = author;
  const notes = optionalText(data.notes, 4000);
  if (notes) details.notes = notes;
  for (const { key, label } of recipeTimeFields) {
    const value = data[key];
    if (value == null || value === "") continue;
    const minutes = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10_080) {
      throw new HttpError(400, `${label} must be a whole number of minutes from 1 to 10,080.`);
    }
    details[key] = minutes;
  }
  return Object.keys(details).length ? details : null;
}

function recipeFields(data: Record<string, unknown>) {
  const title = requiredText(data.title, 180, "Recipe name");
  const rawServings = data.servings;
  const servings = rawServings == null || rawServings === "" ? null
    : typeof rawServings === "number" || typeof rawServings === "string" ? Number(rawServings) : NaN;
  if (servings !== null && (!Number.isInteger(servings) || servings < 1 || servings > 999)) {
    throw new HttpError(400, "Servings must be a whole number from 1 to 999.");
  }
  if (!Array.isArray(data.lines) || data.lines.length > 250) throw new HttpError(400, "Enter up to 250 recipe rows.");

  const lines: RecipeLine[] = [];
  const ingredients: (Omit<typeof t.recipeIngredients.$inferInsert, "ingredientId" | "recipeId"> & { name: string | null })[] = [];
  for (const [position, value] of data.lines.entries()) {
    const row = asObject(value);
    if (row.kind === "ingredient") {
      const rawName = optionalText(row.name, 120);
      const name = rawName ? ingredientKey(rawName) : null;
      const description = optionalText(row.description, 600) || name;
      if (!description) throw new HttpError(400, `Enter an ingredient on row ${position + 1}.`);
      const quantity = parseAmount(optionalText(row.quantity, 60) ?? "");
      if (!quantity) throw new HttpError(400, `Check the amount on row ${position + 1}.`);
      const unit = optionalText(row.unit, 20);
      if (unit && (!recipeUnits.includes(unit) || quantity.amount === null)) {
        throw new HttpError(400, `A unit needs a valid amount on row ${position + 1}.`);
      }
      const measurement = { ...quantity, unit, description };
      ingredients.push({ position, name, ...measurement, line: formatIngredient(measurement) });
    } else if (row.kind === "heading" || row.kind === "subheading" || row.kind === "step") {
      lines.push({ kind: row.kind, position, text: requiredText(row.text, row.kind === "step" ? 2000 : 200, "Row text") });
    } else {
      throw new HttpError(400, "Unrecognized recipe row.");
    }
  }

  return {
    recipe: { title, servings, lines, hasMethod: lines.some(line => line.kind === "step") },
    ingredients,
  };
}

function sourceUrl(value: unknown) {
  const raw = optionalText(value, 2049);
  if (!raw) return "";
  const url = raw.length <= 2048 && recipeSourceUrl(raw);
  if (!url) throw new HttpError(400, "Enter a valid website URL starting with http or https.");
  return url.href;
}

function writeIngredients(tx: Pick<DB, "select" | "insert">, id: string, ingredients: ReturnType<typeof recipeFields>["ingredients"]) {
  for (const { name, ...ingredient } of ingredients) {
    let ingredientId = name ? findIngredient(tx, name)?.id : null;
    if (name && ingredientId == null) {
      ingredientId = tx.insert(t.ingredients).values({ name }).returning({ id: t.ingredients.id }).get().id;
    }
    tx.insert(t.recipeIngredients).values({ ...ingredient, recipeId: id, ingredientId }).run();
  }
}

export function createRecipe(data: Record<string, unknown>) {
  const { requestId } = data;
  if (typeof requestId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(requestId)) {
    throw new HttpError(400, "Invalid recipe request.");
  }
  const id = `paste-${requestId}`;
  const { recipe, ingredients } = recipeFields(data);
  if (!ingredients.length && !recipe.hasMethod) throw new HttpError(400, "Add at least one ingredient or step.");
  const values = { ...recipe, id, sourceUrl: sourceUrl(data.sourceUrl), details: recipeDetails(data.details) };
  getDb().transaction(tx => {
    const result = tx.insert(t.recipes).values(values).onConflictDoNothing({ target: t.recipes.id }).run();
    if (result.changes) writeIngredients(tx, id, ingredients);
  }, { behavior: "immediate" });
  return id;
}

export function updateRecipe(id: string, data: Record<string, unknown>) {
  const revision = data.revision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    throw new HttpError(400, "Invalid recipe revision.");
  }
  const { recipe, ingredients } = recipeFields(data);
  getDb().transaction(tx => {
    const result = tx.update(t.recipes).set({
      ...recipe,
      revision: revision + 1,
      sourceUrl: data.sourceUrl === undefined ? undefined : sourceUrl(data.sourceUrl),
      details: data.details === undefined ? undefined : recipeDetails(data.details),
    }).where(and(eq(t.recipes.id, id), eq(t.recipes.revision, revision))).run();
    if (!result.changes) {
      if (!tx.select({ id: t.recipes.id }).from(t.recipes).where(eq(t.recipes.id, id)).get()) throw notFound();
      throw new HttpError(409, "This recipe changed while you were editing. Reload it before saving.");
    }
    tx.delete(t.recipeIngredients).where(eq(t.recipeIngredients.recipeId, id)).run();
    writeIngredients(tx, id, ingredients);
  }, { behavior: "immediate" });
}

export function renameIngredient(data: Record<string, unknown>) {
  const from = ingredientKey(requiredText(data.from, 120, "Current ingredient name"));
  const to = ingredientKey(requiredText(data.to, 120, "New ingredient name"));
  if (from === to) throw new HttpError(400, "Enter a different ingredient name.");

  const db = getDb();
  return db.transaction(tx => {
    const old = tx.select().from(t.ingredients).where(eq(t.ingredients.name, from)).get();
    if (!old) throw notFound();
    const canonical = tx.select().from(t.ingredients).where(eq(t.ingredients.name, to)).get();
    const alias = tx.select().from(t.ingredientAliases).where(eq(t.ingredientAliases.name, to)).get();
    if (alias && alias.ingredientId !== old.id) {
      throw new HttpError(400, "That name is already an alias. Choose its canonical name from the list.");
    }
    if (canonical) {
      tx.update(t.recipeIngredients).set({ ingredientId: canonical.id })
        .where(eq(t.recipeIngredients.ingredientId, old.id)).run();
      tx.update(t.ingredientAliases).set({ ingredientId: canonical.id })
        .where(eq(t.ingredientAliases.ingredientId, old.id)).run();
      tx.delete(t.ingredients).where(eq(t.ingredients.id, old.id)).run();
    } else {
      if (alias) tx.delete(t.ingredientAliases).where(eq(t.ingredientAliases.name, to)).run();
      tx.update(t.ingredients).set({ name: to }).where(eq(t.ingredients.id, old.id)).run();
    }
    tx.insert(t.ingredientAliases).values({ name: from, ingredientId: canonical?.id ?? old.id }).run();
    return to;
  }, { behavior: "immediate" });
}
