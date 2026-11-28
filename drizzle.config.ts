// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
export default {
  schema: "./src/schema.ts",
  out: "./drizzle",
  dialect: "sqlite",
  dbCredentials: {
    url: Deno.env.get("DATABASE_URL") ?? "file:./tasks.db",
  },
};
