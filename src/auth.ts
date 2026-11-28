// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import bcrypt from "bcryptjs";
import type { MiddlewareHandler } from "hono";
import { eq } from "drizzle-orm";
import type { Db } from "./db.ts";
import { users } from "./schema.ts";
import { config } from "./config.ts";

export const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
export const checkPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

const ACCESS_TOKEN_SECONDS = 15 * 60; // Bonus 6: 15 dakikalık JWT access token
const REFRESH_TOKEN_SECONDS = 7 * 24 * 60 * 60; // Bonus 7: 7 günlük refresh token

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function getHmacKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

/** Bonus 6: HMAC-SHA256 ile imzalanmış JWT üretir. */
export async function signJwt(
  userId: number,
  role: "user" | "admin" = "user",
  ttlSeconds = ACCESS_TOKEN_SECONDS,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" })),
  );
  const payload = base64UrlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        sub: userId,
        role,
        jti: crypto.randomUUID(),
        iat: now,
        exp: now + ttlSeconds,
      }),
    ),
  );
  const data = `${header}.${payload}`;
  const key = await getHmacKey(config.JWT_SECRET);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return `${data}.${base64UrlEncode(new Uint8Array(sig))}`;
}

/** Bonus 6: JWT imzasını ve süresini doğrular; geçerliyse userId döner. */
export async function verifyJwt(token: string): Promise<number | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const key = await getHmacKey(config.JWT_SECRET);
    const sigBytes = base64UrlDecode(sigB64);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(`${headerB64}.${payloadB64}`),
    );
    if (!valid) return null;

    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(payloadB64)),
    ) as { sub?: unknown; exp?: unknown };
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || payload.exp <= now) return null;
    const sub = Number(payload.sub);
    return Number.isInteger(sub) && sub > 0 ? sub : null;
  } catch {
    return null;
  }
}

/** Bonus 6 & 7: JWT access token + veritabanında saklanan refresh token üretir. */
export async function createAuthTokens(
  db: Db,
  userId: number,
  role: "user" | "admin" = "user",
): Promise<{ token: string; refreshToken: string }> {
  const token = await signJwt(userId, role);
  const refreshToken = crypto.randomUUID();
  await db.client.execute({
    sql:
      "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, strftime('%s','now') + ?)",
    args: [refreshToken, userId, REFRESH_TOKEN_SECONDS],
  });
  return { token, refreshToken };
}

/** Geriye uyumlu giriş yardımcısı. */
export async function createSession(db: Db, userId: number): Promise<string> {
  const { token } = await createAuthTokens(db, userId);
  return token;
}

/** Bonus 7: Geçerli refresh token'ı doğrular, eskisini iptal edip yeni token çifti üretir. */
export async function rotateRefreshToken(
  db: Db,
  refreshToken: string,
): Promise<{ token: string; refreshToken: string } | null> {
  const res = await db.client.execute({
    sql:
      "SELECT user_id FROM sessions WHERE token = ? AND expires_at > strftime('%s','now')",
    args: [refreshToken],
  });
  const rawUserId = res.rows[0]?.user_id;
  if (rawUserId === undefined) return null;

  const userId = Number(rawUserId);
  await db.client.execute({
    sql: "DELETE FROM sessions WHERE token = ?",
    args: [refreshToken],
  });

  const [user] = await db.db.select().from(users).where(eq(users.id, userId));
  if (!user) return null;

  return await createAuthTokens(db, user.id, user.role);
}

/** Bonus 7: Refresh token'ı geçersiz kılar (logout). */
export async function revokeRefreshToken(db: Db, refreshToken: string): Promise<void> {
  await db.client.execute({
    sql: "DELETE FROM sessions WHERE token = ?",
    args: [refreshToken],
  });
}

/** JWT'yi (veya aktif oturum token'ını) doğrular ve userId döner. */
export async function userIdFromToken(db: Db, token: string): Promise<number | null> {
  if (!token) return null;
  const jwtUserId = await verifyJwt(token);
  if (jwtUserId !== null) return jwtUserId;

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