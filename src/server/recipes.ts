import "server-only";
import { and, asc, count, eq, exists, isNotNull, isNull, notExists, or, sql } from "drizzle-orm";
import { getDb, t, type DB } from "@/db";
import type { RecipeLine } from "@/db/schema";
import { HttpError, notFound, optionalText, requiredText } from "@/server/http";
import { formatIngredient, ingredientKey, parseAmount, recipeUnits } from "../../scripts/recipe-measurements.mjs";

function findIngredient(db: Pick<DB, "select">, name: string) {
  return db.select({ id: t.ingredientAliases.ingredientId }).from(t.ingredientAliases)
    .where(eq(t.ingredientAliases.name, name)).get()
    ?? db.select({ id: t.ingredients.id }).from(t.ingredients).where(eq(t.ingredients.name, name)).get();
}

export type RecipeWorkFilter = "needs-work" | "no-ingredients" | "no-directions";

export function listRecipes(query: string, terms: readonly string[], work?: RecipeWorkFilter, archived = false) {
  const db = getDb();
  const ingredientConditions = terms.map(ingredient => {
    const term = ingredientKey(ingredient);
    const exact = findIngredient(db, term);
    return exists(db.select({ id: t.recipeIngredients.recipeId })
      .from(t.recipeIngredients)
      .innerJoin(t.ingredients, eq(t.ingredients.id, t.recipeIngredients.ingredientId))
      .where(and(
        eq(t.recipeIngredients.recipeId, t.recipes.id),
        exact ? eq(t.ingredients.id, exact.id) : sql`instr(${t.ingredients.name}, ${term}) > 0`,
      )));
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
      query ? sql`instr(lower(${t.recipes.title}), ${query.toLowerCase()}) > 0` : undefined,
      ...ingredientConditions,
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

export function updateRecipe(id: string, data: Record<string, unknown>) {
  const title = requiredText(data.title, 180, "Recipe name");
  const rawServings = data.servings;
  const servings = rawServings == null || rawServings === "" ? null
    : typeof rawServings === "number" || typeof rawServings === "string" ? Number(rawServings) : NaN;
  if (servings !== null && (!Number.isInteger(servings) || servings < 1 || servings > 999)) {
    throw new HttpError(400, "Servings must be a whole number from 1 to 999.");
  }
  const revision = data.revision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    throw new HttpError(400, "Invalid recipe revision.");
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

  getDb().transaction(tx => {
    const result = tx.update(t.recipes).set({
      title, servings, revision: revision + 1, lines, hasMethod: lines.some(line => line.kind === "step"),
    }).where(and(eq(t.recipes.id, id), eq(t.recipes.revision, revision))).run();
    if (!result.changes) {
      if (!tx.select({ id: t.recipes.id }).from(t.recipes).where(eq(t.recipes.id, id)).get()) throw notFound();
      throw new HttpError(409, "This recipe changed while you were editing. Reload it before saving.");
    }

    tx.delete(t.recipeIngredients).where(eq(t.recipeIngredients.recipeId, id)).run();
    for (const { name, ...ingredient } of ingredients) {
      let ingredientId = name ? findIngredient(tx, name)?.id : null;
      if (name && ingredientId == null) {
        ingredientId = tx.insert(t.ingredients).values({ name }).returning({ id: t.ingredients.id }).get().id;
      }
      tx.insert(t.recipeIngredients).values({ ...ingredient, recipeId: id, ingredientId }).run();
    }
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
