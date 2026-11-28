// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import type { Db } from "./db.ts";

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

/** Süresi dolmuş oturumları ve retention süresini aşmış silinmiş görevleri temizler. */
export async function cleanupExpiredData(
  db: Db,
  retentionSeconds = THIRTY_DAYS_SECONDS,
): Promise<{ deletedSessions: number; purgedTasks: number }> {
  const sessionRes = await db.client.execute(
    "DELETE FROM sessions WHERE expires_at <= strftime('%s','now')",
  );

  const taskRes = await db.client.execute({
    sql:
      "DELETE FROM tasks WHERE deleted_at IS NOT NULL AND deleted_at <= strftime('%s','now') - ?",
    args: [retentionSeconds],
  });

  return {
    deletedSessions: Number(sessionRes.rowsAffected ?? 0),
    purgedTasks: Number(taskRes.rowsAffected ?? 0),
  };
}
