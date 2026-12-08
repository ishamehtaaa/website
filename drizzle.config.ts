import { defineConfig } from "drizzle-kit";

// `npm run db:generate` diffs src/db/schema.ts against the last migration and
// writes the next one into ./drizzle. The app applies pending migrations on start.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
