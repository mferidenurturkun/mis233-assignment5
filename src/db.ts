// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { drizzle } from "drizzle-orm/libsql";
import { createClient } from "@libsql/client";
import * as schema from "./schema.ts";

export type Db = ReturnType<typeof createDb>;

/** Open a database. Tests pass "file::memory:" or a temporary file. */
export function createDb(url: string) {
  const client = createClient({ url });
  const db = drizzle(client, { schema });
  return { db, client };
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

  // Mevcut yerel veritabanı dosyaları için eksik sütunları güvenle ekle
  const userCols = await client.execute("PRAGMA table_info(users)");
  if (!userCols.rows.some((r) => String(r.name) === "role")) {
    await client.execute(
      "ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'",
    );
  }

  const taskCols = await client.execute("PRAGMA table_info(tasks)");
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