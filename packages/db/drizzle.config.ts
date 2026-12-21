import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  migrations: { schema: "shop", table: "migrations" },
  out: "./migrations",
  schema: "./src/schema.ts",

  schemaFilter: ["shop"],
});
