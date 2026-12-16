// Emit a self-contained Node program that can add this Mac's recipes to the
// production database. Pasted recipes are saved directly on the website.
const Database = require("better-sqlite3");

function importRecipes(bundle) {
  const Database = require("better-sqlite3");
  const db = new Database(process.env.DB_PATH || "data/site.db", { fileMustExist: true });
  try {
    db.pragma("foreign_keys = ON");
    db.pragma("busy_timeout = 5000");
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='ingredient_aliases'").get()) {
      throw new Error("Deploy the recipe feature and start the site before importing.");
    }

    const addRecipe = db.prepare(
      "INSERT INTO recipes (id,title,source_url,lines,has_method,servings,revision) VALUES (@id,@title,@source_url,@lines,@has_method,@servings,@revision) ON CONFLICT(id) DO NOTHING",
    );
    const addName = db.prepare("INSERT INTO ingredients (name) VALUES (?) ON CONFLICT(name) DO NOTHING");
    const findName = db.prepare("SELECT id FROM ingredients WHERE name=?");
    const findAlias = db.prepare("SELECT ingredient_id AS id FROM ingredient_aliases WHERE name=?");
    const addAlias = db.prepare("INSERT INTO ingredient_aliases (name, ingredient_id) VALUES (?, ?) ON CONFLICT(name) DO NOTHING");
    const addLine = db.prepare(
      "INSERT INTO recipe_ingredients (recipe_id,ingredient_id,position,line,amount,amount_max,unit,description) VALUES (@recipe_id,@ingredient_id,@position,@line,@amount,@amount_max,@unit,@description)",
    );

    function resolveName(name) {
      if (name === null) return null;
      const existing = findAlias.get(name) ?? findName.get(name);
      if (existing) return existing.id;
      addName.run(name);
      return findName.get(name).id;
    }

    const added = db.transaction(() => {
      const inserted = new Set();
      for (const recipe of bundle.recipes) {
        if (addRecipe.run(recipe).changes) inserted.add(recipe.id);
      }
      for (const { name, ...line } of bundle.ingredients) {
        if (inserted.has(line.recipe_id)) addLine.run({ ...line, ingredient_id: resolveName(name) });
      }
      for (const { name, target } of bundle.aliases) {
        if (!findName.get(name) && !findAlias.get(name)) addAlias.run(name, resolveName(target));
      }
      return inserted.size;
    }).immediate();
    console.log("Production import: %d recipes added, %d already present.", added, bundle.recipes.length - added);
  } finally {
    db.close();
  }
}

const db = new Database(process.env.DB_PATH || "data/site.db", { readonly: true });
try {
  const bundle = db.transaction(() => ({
    recipes: db.prepare("SELECT id, title, source_url, lines, has_method, servings, revision FROM recipes WHERE id NOT GLOB 'paste-*' ORDER BY id").all(),
    ingredients: db.prepare(`
      SELECT ri.recipe_id, i.name, ri.position, ri.line, ri.amount, ri.amount_max, ri.unit, ri.description
      FROM recipe_ingredients ri LEFT JOIN ingredients i ON i.id = ri.ingredient_id
      WHERE ri.recipe_id NOT GLOB 'paste-*'
      ORDER BY ri.recipe_id, ri.position
    `).all(),
    aliases: db.prepare(`
      SELECT a.name, i.name AS target FROM ingredient_aliases a JOIN ingredients i ON a.ingredient_id = i.id
      ORDER BY a.name
    `).all(),
  }))();
  process.stdout.write(`(${importRecipes.toString()})(${JSON.stringify(bundle)});\n`);
} finally {
  db.close();
}
