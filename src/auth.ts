// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import bcrypt from "bcryptjs";
import type { MiddlewareHandler } from "hono";
import { eq } from "drizzle-orm";
import type { Db } from "./db.ts";
import { users } from "./schema.ts";

export const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
export const checkPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

const SESSION_SECONDS = 60 * 60; // a session lives for one hour

/** Log a user in: store a random token for them and return it. */
export async function createSession(db: Db, userId: number): Promise<string> {
  const token = crypto.randomUUID();
  await db.client.execute({
    sql:
      "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, strftime('%s','now') + ?)",
    args: [token, userId, SESSION_SECONDS],
  });
  return token;
}

/** Return the user id that owns a valid, unexpired token, or null. */
export async function userIdFromToken(db: Db, token: string): Promise<number | null> {
  const res = await db.client.execute({
    sql:
      "SELECT user_id FROM sessions WHERE token = ? AND expires_at > strftime('%s','now')",
    args: [token],
  });
  const id = res.rows[0]?.user_id;
  return id === undefined ? null : Number(id);
}

export type Env = { Variables: { userId: number; requestId: string } };

/** Token'ı okur, geçerliyse userId'yi context'e yazar, değilse 401 döner. */
export const requireAuth = (db: Db): MiddlewareHandler<Env> =>
  async (c, next) => {
    const token = (c.req.header("authorization") ?? "").replace("Bearer ", "");
    const id = await userIdFromToken(db, token);
    if (id === null) {
      return c.json({ error: "unauthorized", requestId: c.get("requestId") }, 401);
    }
    c.set("userId", id);
    await next();
  };

/** Bonus 9: Kullanıcının admin rolüne sahip olduğunu doğrular, değilse 403 döner. */
export const requireAdmin = (db: Db): MiddlewareHandler<Env> =>
  async (c, next) => {
    const userId = c.get("userId");
    const [user] = await db.db.select().from(users).where(eq(users.id, userId));
    if (!user || user.role !== "admin") {
      return c.json({ error: "admin role required", requestId: c.get("requestId") }, 403);
    }
    await next();
  };