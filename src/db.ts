// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { drizzle } from "drizzle-orm/libsql";
import { type Client, createClient } from "@libsql/client";
import * as schema from "./schema.ts";
import { Pool } from "./pool.ts";

export type Db = ReturnType<typeof createDb>;

/** Open a database with a connection pool (Bonus 6 Option B) and cloud token support (Bonus 19). */
export function createDb(url: string, poolSize = 4) {
  const authToken = Deno.env.get("DATABASE_AUTH_TOKEN");
  const isMemory = url === "file::memory:" || url === ":memory:";
  const count = isMemory ? 1 : Math.max(1, poolSize);

  const clients: Client[] = [];
  for (let i = 0; i < count; i++) {
    clients.push(authToken ? createClient({ url, authToken }) : createClient({ url }));
  }

  const client = clients[0];
  const db = drizzle(client, { schema });
  const pool = new Pool(clients.map((c) => drizzle(c, { schema })));

  return { db, client, pool, clients };
}

/** Create the tables and indexes if they do not exist yet. */
export async function migrate({ client }: Db) {
  await client.batch([
    `CREATE TABLE IF NOT EXISTS users (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       email TEXT NOT NULL UNIQUE,
       password_hash TEXT NOT NULL,
       role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),
       created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
     )`,
    `CREATE TABLE IF NOT EXISTS sessions (
       token TEXT PRIMARY KEY,
       user_id INTEGER NOT NULL REFERENCES users(id),
       expires_at INTEGER NOT NULL
     )`,
    `CREATE TABLE IF NOT EXISTS tasks (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       user_id INTEGER NOT NULL REFERENCES users(id),
       title TEXT NOT NULL,
       status TEXT NOT NULL DEFAULT 'todo'
         CHECK(status IN ('todo','in-progress','done')),
       priority TEXT NOT NULL DEFAULT 'medium'
         CHECK(priority IN ('low','medium','high')),
       due_date INTEGER,
       deleted_at INTEGER,
       created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
     )`,
    `CREATE TABLE IF NOT EXISTS attachments (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       task_id INTEGER NOT NULL REFERENCES tasks(id),
       user_id INTEGER NOT NULL REFERENCES users(id),
       filename TEXT NOT NULL,
       content_type TEXT NOT NULL,
       size INTEGER NOT NULL,
       storage_path TEXT NOT NULL,
       created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
     )`,
  ]);

  const userCols = await client.execute("PRAGMA table_info(users)");
  if (!userCols.rows.some((r) => String(r.name) === "role")) {
    await client.execute(
      "ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'",
    );
  }

  const taskCols = await client.execute("PRAGMA table_info(tasks)");
  if (!taskCols.rows.some((r) => String(r.name) === "due_date")) {
    await client.execute("ALTER TABLE tasks ADD COLUMN due_date INTEGER");
  }
  if (!taskCols.rows.some((r) => String(r.name) === "deleted_at")) {
    await client.execute("ALTER TABLE tasks ADD COLUMN deleted_at INTEGER");
  }

  await client.batch([
    `CREATE INDEX IF NOT EXISTS idx_tasks_user_deleted_status
       ON tasks(user_id, deleted_at, status)`,
    `CREATE INDEX IF NOT EXISTS idx_sessions_user_id
       ON sessions(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_attachments_task_id
       ON attachments(task_id)`,
  ]);
}
