// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { createDb, migrate } from "./db.ts";

const db = createDb(config.DATABASE_URL);
await migrate(db);

const kv = await Deno.openKv();

Deno.serve({ port: config.PORT }, createApp(db, { kv }).fetch);

