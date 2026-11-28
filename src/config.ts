// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  DATABASE_URL: z.string().min(1).default("file:./tasks.db"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  JWT_SECRET: z.string().min(1).default("dev-secret-change-in-production"),
});

export type AppConfig = Readonly<z.infer<typeof envSchema>>;

export function parseConfig(
  raw: Record<string, string | undefined>,
): AppConfig {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    console.error(
      "Invalid environment configuration:",
      parsed.error.flatten().fieldErrors,
    );
    throw new Error("Invalid environment configuration");
  }
  return Object.freeze(parsed.data);
}

export const config = parseConfig({
  PORT: Deno.env.get("PORT"),
  DATABASE_URL: Deno.env.get("DATABASE_URL"),
  NODE_ENV: Deno.env.get("NODE_ENV"),
  JWT_SECRET: Deno.env.get("JWT_SECRET"),
});
