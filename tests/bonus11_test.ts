// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { assertEquals, assertThrows } from "jsr:@std/assert";
import { parseConfig } from "../src/config.ts";
import { createDb, migrate } from "../src/db.ts";
import { createApp } from "../src/app.ts";

Deno.test("Bonus 11: parseConfig validates defaults and rejects invalid env", () => {
  const defaults = parseConfig({});
  assertEquals(defaults.PORT, 8000);
  assertEquals(defaults.DATABASE_URL, "file:./tasks.db");
  assertEquals(defaults.NODE_ENV, "development");

  const custom = parseConfig({
    PORT: "9090",
    DATABASE_URL: "file::memory:",
    NODE_ENV: "production",
    JWT_SECRET: "super-secret",
  });
  assertEquals(custom.PORT, 9090);
  assertEquals(custom.NODE_ENV, "production");

  assertThrows(() => parseConfig({ PORT: "not-a-number" }));
  assertThrows(() => parseConfig({ NODE_ENV: "staging" }));
});

Deno.test("Bonus 11: GET /health and GET /ready verify server and database", async () => {
  const db = createDb("file::memory:");
  await migrate(db);
  const app = createApp(db);

  const healthRes = await app.request("/health");
  assertEquals(healthRes.status, 200);
  assertEquals(await healthRes.json(), { ok: true });

  const readyRes = await app.request("/ready");
  assertEquals(readyRes.status, 200);
  assertEquals(await readyRes.json(), { ok: true, db: "ok" });

  // Veritabanı kapatıldığında /ready 503 dönmeli
  db.client.close();
  const downRes = await app.request("/ready");
  assertEquals(downRes.status, 503);
  const downBody = await downRes.json();
  assertEquals(downBody.ok, false);
  assertEquals(downBody.db, "unavailable");
});