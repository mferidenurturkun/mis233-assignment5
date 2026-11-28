// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { createApp } from "./app.ts";
import { cleanupExpiredData } from "./cleanup.ts";
import { config } from "./config.ts";
import { createDb, migrate } from "./db.ts";

const db = createDb(config.DATABASE_URL);
await migrate(db);

const kv = await Deno.openKv();

// Bonus 12: Saatlik arka plan temizlik görevi
Deno.cron("cleanup-expired-sessions-and-tasks", "0 * * * *", async () => {
  const result = await cleanupExpiredData(db);
  console.log(JSON.stringify({ event: "cron.cleanup", ...result }));
});

Deno.serve({ port: config.PORT }, createApp(db, { kv }).fetch);
