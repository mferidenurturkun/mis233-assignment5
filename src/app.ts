// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { type Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { attachments, tasks, users } from "./schema.ts";
import {
  checkPassword,
  createAuthTokens,
  hashPassword,
  requireAdmin,
  requireAuth,
  revokeRefreshToken,
  rotateRefreshToken,
  userIdFromToken,
} from "./auth.ts";
import type { Env } from "./auth.ts";
import { config } from "./config.ts";

const TASK_STATUSES = ["todo", "in-progress", "done"] as const;
const TASK_PRIORITIES = ["low", "medium", "high"] as const;

type TaskRow = typeof tasks.$inferSelect;

type OwnedTaskResult =
  | { ok: true; task: TaskRow }
  | { ok: false; status: 403 | 404; message: string };

type RateEntry = { count: number; resetAt: number };
type CacheEntry<T> = { value: T; expiresAt: number };

type TaskRealtimeEvent = {
  type: "task.created" | "task.updated" | "task.deleted" | "task.restored";
  taskId: number;
  task?: TaskRow;
};

export type AppOptions = {
  kv?: Deno.Kv;
  cacheTtlMs?: number;
  adminCode?: string;
  uploadsDir?: string;
};

/** Build the whole application around a database, so tests can give it their own. */
export function createApp(db: Db, options: AppOptions = {}) {
  const app = new Hono<Env>();
  const kv = options.kv;
  const taskItemCacheTtlMs = options.cacheTtlMs ?? 60_000; // Bonus 16: 60 saniye
  const adminInviteCode = options.adminCode ?? config.JWT_SECRET;
  const uploadsDir = options.uploadsDir ?? "./uploads";
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

  // ── Bonus 13: Kullanıcı bazlı WebSocket istemci havuzu ──────────────────
  const wsClients = new Map<number, Set<WebSocket>>();

  function broadcastTaskEvent(userId: number, event: TaskRealtimeEvent) {
    const sockets = wsClients.get(userId);
    if (!sockets || sockets.size === 0) return;
    const payload = JSON.stringify(event);
    for (const socket of sockets) {
      if (socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(payload);
        } catch {
          sockets.delete(socket);
        }
      }
    }
  }

  function getClientIp(c: Context<Env>): string {
    return (
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
      c.req.header("x-real-ip") ||
      "local"
    );
  }

  // ── Bonus 10: Request ID & Structured JSON Request Logging ──────────────
  app.use("*", async (c, next) => {
    const incomingId = c.req.header("x-request-id")?.trim();
    const requestId = incomingId && incomingId.length > 0
      ? incomingId
      : crypto.randomUUID();
    c.set("requestId", requestId);
    c.header("X-Request-Id", requestId);

    const startedAt = performance.now();
    await next();
    c.header("X-Request-Id", requestId);

    const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
    console.log(
      JSON.stringify({
        requestId,
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs,
      }),
    );
  });

  // ── Yardımcı: standart hata şekli (requestId dahil) ─────────────────────
  const fail = (
    c: Context<Env>,
    status: ContentfulStatusCode,
    message: string,
    issues?: unknown[],
  ) =>
    c.json(
      {
        error: message,
        requestId: c.get("requestId"),
        ...(issues ? { issues } : {}),
      },
      status,
    );

  // ── Genel Rate Limit (120 istek / dk) ───────────────────────────────────
  const rateBuckets = new Map<string, RateEntry>();
  const RATE_WINDOW_MS = 60_000;
  const RATE_MAX_REQUESTS = 120;

  app.use("*", async (c, next) => {
    const clientKey = getClientIp(c);
    const now = Date.now();
    const current = rateBuckets.get(clientKey);

    if (!current || now >= current.resetAt) {
      rateBuckets.set(clientKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
    } else {
      current.count += 1;
      if (current.count > RATE_MAX_REQUESTS) {
        const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
        c.header("Retry-After", String(retryAfterSec));
        return fail(c, 429, "rate limit exceeded");
      }
    }

    await next();
  });

  // ── Bonus 15: /auth/login Hatalı Giriş Rate Limiter (5 deneme / dk) ─────
  const loginFailures = new Map<string, RateEntry>();
  const LOGIN_WINDOW_MS = 60_000;
  const LOGIN_MAX_FAILURES = 5;

  function recordFailedLogin(ip: string, now: number) {
    const entry = loginFailures.get(ip);
    if (!entry || now >= entry.resetAt) {
      loginFailures.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    } else {
      entry.count += 1;
    }
  }

  // ── Bonus 16: Deno KV Tekil Görev Cache + Liste Cache ───────────────────
  const fallbackItemCache = new Map<string, CacheEntry<TaskRow>>();
  const taskListCache = new Map<string, CacheEntry<unknown>>();
  const LIST_CACHE_TTL_MS = 10_000;

  async function getCachedTaskItem(taskId: number): Promise<TaskRow | null> {
    if (kv) {
      const entry = await kv.get<TaskRow>(["task", taskId]);
      return entry.value ?? null;
    }
    const local = fallbackItemCache.get(`task:${taskId}`);
    if (local && Date.now() < local.expiresAt) return local.value;
    fallbackItemCache.delete(`task:${taskId}`);
    return null;
  }

  async function setCachedTaskItem(task: TaskRow): Promise<void> {
    if (kv) {
      await kv.set(["task", task.id], task, { expireIn: taskItemCacheTtlMs });
      return;
    }
    fallbackItemCache.set(`task:${task.id}`, {
      value: task,
      expiresAt: Date.now() + taskItemCacheTtlMs,
    });
  }

  async function invalidateTaskCaches(userId: number, taskId?: number): Promise<void> {
    const prefix = `u:${userId}:`;
    for (const key of taskListCache.keys()) {
      if (key.startsWith(prefix)) {
        taskListCache.delete(key);
      }
    }
    if (taskId !== undefined) {
      if (kv) {
        await kv.delete(["task", taskId]);
      }
      fallbackItemCache.delete(`task:${taskId}`);
    }
  }

  // ── Zod şemaları ────────────────────────────────────────────────────────
  const Credentials = z.object({
    email: z.string().email(),
    password: z.string().min(8),
  });

  const RegisterBody = Credentials.extend({
    welcomeTask: z.boolean().optional(),
    adminCode: z.string().optional(),
  });

  const RefreshBody = z.object({
    refreshToken: z.string().min(1),
  });

  const CreateTaskBody = z.object({
    title: z.string().trim().min(1),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
  });

  const UpdateTaskBody = z.object({
    title: z.string().trim().min(1).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
  });

  const TaskResponseSchema = z.object({
    id: z.number().int(),
    userId: z.number().int(),
    title: z.string(),
    status: z.enum(TASK_STATUSES),
    priority: z.enum(TASK_PRIORITIES),
    deletedAt: z.number().int().nullable(),
    createdAt: z.number().int(),
  });

  // ── Health & Readiness (Bonus 11) ───────────────────────────────────────
  app.get("/health", (c) => c.json({ ok: true }));

  app.get("/ready", async (c) => {
    try {
      await db.client.execute("SELECT 1");
      return c.json({ ok: true, db: "ok" });
    } catch {
      return c.json(
        {
          ok: false,
          db: "unavailable",
          error: "database unavailable",
          requestId: c.get("requestId"),
        },
        503,
      );
    }
  });

  // ── Bonus 13: WebSocket gerçek zamanlı görev bildirimleri (/ws) ─────────
  app.get("/ws", async (c) => {
    const headerToken = (c.req.header("authorization") ?? "").replace("Bearer ", "");
    const token = c.req.query("token") ?? headerToken;
    const userId = await userIdFromToken(db, token);
    if (userId === null) {
      return fail(c, 401, "unauthorized");
    }

    if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
      return fail(c, 400, "websocket upgrade required");
    }

    const { socket, response } = Deno.upgradeWebSocket(c.req.raw);

    socket.onopen = () => {
      let group = wsClients.get(userId);
      if (!group) {
        group = new Set<WebSocket>();
        wsClients.set(userId, group);
      }
      group.add(socket);
      socket.send(JSON.stringify({ type: "connected", userId }));
    };

    const cleanupSocket = () => {
      const group = wsClients.get(userId);
      if (group) {
        group.delete(socket);
        if (group.size === 0) wsClients.delete(userId);
      }
    };

    socket.onclose = cleanupSocket;
    socket.onerror = cleanupSocket;

    return response;
  });

  // ── Bonus 8: Zod şemalarından üretilen OpenAPI 3.0 spec & Swagger UI ────
  app.get("/openapi.json", (c) => {
    const credentialsSchema = z.toJSONSchema(Credentials, { target: "openapi-3.0" });
    const createTaskSchema = z.toJSONSchema(CreateTaskBody, { target: "openapi-3.0" });
    const updateTaskSchema = z.toJSONSchema(UpdateTaskBody, { target: "openapi-3.0" });
    const taskSchema = z.toJSONSchema(TaskResponseSchema, { target: "openapi-3.0" });

    return c.json({
      openapi: "3.0.0",
      info: {
        title: "Tasks API",
        version: "1.0.0",
        description:
          "Authenticated Tasks REST API built with Hono, Zod, and Drizzle ORM.",
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "JWT",
          },
        },
        schemas: {
          Credentials: credentialsSchema,
          CreateTask: createTaskSchema,
          UpdateTask: updateTaskSchema,
          Task: taskSchema,
        },
      },
      paths: {
        "/health": {
          get: {
            summary: "Health check",
            responses: { "200": { description: "OK" } },
          },
        },
        "/ready": {
          get: {
            summary: "Readiness check (verifies database connection)",
            responses: {
              "200": { description: "Ready" },
              "503": { description: "Database unavailable" },
            },
          },
        },
        "/ws": {
          get: {
            summary: "WebSocket endpoint for real-time task events",
            parameters: [
              { name: "token", in: "query", required: true, schema: { type: "string" } },
            ],
            responses: {
              "101": { description: "Switching Protocols" },
              "401": { description: "Unauthorized" },
            },
          },
        },
        "/openapi.json": {
          get: {
            summary: "OpenAPI 3.0 specification generated from Zod schemas",
            responses: { "200": { description: "Spec JSON" } },
          },
        },
        "/docs": {
          get: {
            summary: "Interactive Swagger UI",
            responses: { "200": { description: "Swagger UI HTML page" } },
          },
        },
        "/auth/register": {
          post: {
            summary: "Register a new user inside a database transaction",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Credentials" },
                },
              },
            },
            responses: {
              "201": { description: "Created" },
              "400": { description: "Validation failed" },
              "409": { description: "Email already taken" },
            },
          },
        },
        "/auth/login": {
          post: {
            summary: "Login and obtain JWT access token and refresh token",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Credentials" },
                },
              },
            },
            responses: {
              "200": { description: "Authenticated" },
              "400": { description: "Validation failed" },
              "401": { description: "Invalid email or password" },
              "429": { description: "Too many failed login attempts" },
            },
          },
        },
        "/auth/refresh": {
          post: {
            summary: "Exchange refresh token for a new JWT and rotated refresh token",
            responses: {
              "200": { description: "Tokens rotated" },
              "401": { description: "Invalid or expired refresh token" },
            },
          },
        },
        "/auth/logout": {
          post: {
            summary: "Revoke refresh token",
            responses: { "200": { description: "Logged out" } },
          },
        },
        "/api/me/summary": {
          get: {
            summary: "Single-query task counts grouped by status and priority",
            security: [{ bearerAuth: [] }],
            responses: { "200": { description: "Summary counts" } },
          },
        },
        "/api/admin/tasks": {
          get: {
            summary: "List all users' active tasks (admin role required)",
            security: [{ bearerAuth: [] }],
            responses: {
              "200": { description: "All tasks" },
              "403": { description: "Admin role required" },
            },
          },
        },
        "/api/tasks": {
          get: {
            summary: "List authenticated user's active tasks",
            security: [{ bearerAuth: [] }],
            parameters: [
              {
                name: "status",
                in: "query",
                schema: { type: "string", enum: TASK_STATUSES },
              },
              {
                name: "priority",
                in: "query",
                schema: { type: "string", enum: TASK_PRIORITIES },
              },
              { name: "page", in: "query", schema: { type: "integer", default: 1 } },
              { name: "limit", in: "query", schema: { type: "integer", default: 10 } },
            ],
            responses: {
              "200": { description: "Paginated tasks" },
              "401": { description: "Unauthorized" },
            },
          },
          post: {
            summary: "Create a task",
            security: [{ bearerAuth: [] }],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/CreateTask" },
                },
              },
            },
            responses: {
              "201": { description: "Created" },
              "400": { description: "Validation failed" },
            },
          },
        },
        "/api/tasks/{id}": {
          get: {
            summary: "Get active task by id (cached 60s in Deno KV)",
            security: [{ bearerAuth: [] }],
            parameters: [
              { name: "id", in: "path", required: true, schema: { type: "integer" } },
            ],
            responses: {
              "200": { description: "Task" },
              "403": { description: "Forbidden" },
              "404": { description: "Not found" },
            },
          },
          patch: {
            summary: "Update active task by id",
            security: [{ bearerAuth: [] }],
            parameters: [
              { name: "id", in: "path", required: true, schema: { type: "integer" } },
            ],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/UpdateTask" },
                },
              },
            },
            responses: {
              "200": { description: "Updated" },
              "403": { description: "Forbidden" },
              "404": { description: "Not found" },
            },
          },
          put: {
            summary: "Replace/update active task by id",
            security: [{ bearerAuth: [] }],
            parameters: [
              { name: "id", in: "path", required: true, schema: { type: "integer" } },
            ],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/UpdateTask" },
                },
              },
            },
            responses: {
              "200": { description: "Updated" },
              "403": { description: "Forbidden" },
              "404": { description: "Not found" },
            },
          },
          delete: {
            summary: "Soft-delete task by id",
            security: [{ bearerAuth: [] }],
            parameters: [
              { name: "id", in: "path", required: true, schema: { type: "integer" } },
            ],
            responses: {
              "200": { description: "Soft deleted" },
              "403": { description: "Forbidden" },
              "404": { description: "Not found" },
            },
          },
        },
        "/api/tasks/{id}/restore": {
          post: {
            summary: "Restore a soft-deleted task",
            security: [{ bearerAuth: [] }],
            parameters: [
              { name: "id", in: "path", required: true, schema: { type: "integer" } },
            ],
            responses: {
              "200": { description: "Restored task" },
              "400": { description: "Task is not deleted" },
              "403": { description: "Forbidden" },
              "404": { description: "Not found" },
            },
          },
        },
        "/api/tasks/{id}/attachments": {
          get: {
            summary: "List file attachments for a task",
            security: [{ bearerAuth: [] }],
            responses: { "200": { description: "Attachments list" } },
          },
          post: {
            summary: "Upload a file attachment (multipart/form-data) to a task",
            security: [{ bearerAuth: [] }],
            responses: {
              "201": { description: "Uploaded" },
              "400": { description: "Invalid file" },
            },
          },
        },
      },
    });
  });

  app.get("/docs", (c) => {
    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Tasks API — Swagger UI</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.onload = () => {
        window.ui = SwaggerUIBundle({
          url: "/openapi.json",
          dom_id: "#swagger-ui",
        });
      };
    </script>
  </body>
</html>`;
    return c.html(html);
  });

  // ── Yardımcı: :id doğrulama ve sahiplik kontrolü ────────────────────────
  function parseTaskId(rawId: string | undefined): number | null {
    if (!rawId || !/^\d+$/.test(rawId)) return null;
    const num = Number(rawId);
    return Number.isSafeInteger(num) && num > 0 ? num : null;
  }

  async function findOwnedTask(
    taskId: number,
    userId: number,
    includeDeleted = false,
  ): Promise<OwnedTaskResult> {
    const [task] = await db.db.select().from(tasks).where(eq(tasks.id, taskId));
    if (!task) return { ok: false, status: 404, message: "task not found" };
    if (task.userId !== userId) return { ok: false, status: 403, message: "forbidden" };
    if (!includeDeleted && task.deletedAt !== null) {
      return { ok: false, status: 404, message: "task not found" };
    }
    return { ok: true, task };
  }

  // ── POST /auth/register (Bonus 2: Transaction + Bonus 9: Role) ──────────
  app.post("/auth/register", async (c) => {
    const parsed = RegisterBody.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return fail(c, 400, "validation failed", parsed.error.issues);
    }
    const { email, password, welcomeTask, adminCode } = parsed.data;

    const existing = await db.db.select().from(users).where(eq(users.email, email));
    if (existing.length > 0) {
      return fail(c, 409, "email already taken");
    }

    const passwordHash = await hashPassword(password);
    const role: "user" | "admin" = adminCode && adminCode === adminInviteCode
      ? "admin"
      : "user";

    const createdUser = await db.db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ email, passwordHash, role })
        .returning();

      if (welcomeTask) {
        await tx.insert(tasks).values({
          userId: user.id,
          title: "Welcome! Create your first task",
          status: "todo",
          priority: "medium",
        });
      }

      return user;
    });

    return c.json(
      { id: createdUser.id, email: createdUser.email, role: createdUser.role },
      201,
    );
  });

  // ── POST /auth/login (Bonus 6: JWT + Bonus 7: Refresh token) ────────────
  app.post("/auth/login", async (c) => {
    const ip = getClientIp(c);
    const now = Date.now();
    const failEntry = loginFailures.get(ip);

    if (failEntry && now < failEntry.resetAt && failEntry.count >= LOGIN_MAX_FAILURES) {
      const retryAfterSec = Math.max(1, Math.ceil((failEntry.resetAt - now) / 1000));
      c.header("Retry-After", String(retryAfterSec));
      return fail(c, 429, "too many failed login attempts");
    }

    const parsed = Credentials.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return fail(c, 400, "validation failed", parsed.error.issues);
    }
    const { email, password } = parsed.data;

    const [user] = await db.db.select().from(users).where(eq(users.email, email));

    if (!user || !(await checkPassword(password, user.passwordHash))) {
      recordFailedLogin(ip, now);
      return fail(c, 401, "invalid email or password");
    }

    loginFailures.delete(ip);
    const tokens = await createAuthTokens(db, user.id, user.role);
    return c.json(tokens);
  });

  // ── Bonus 7: POST /auth/refresh & POST /auth/logout ─────────────────────
  app.post("/auth/refresh", async (c) => {
    const parsed = RefreshBody.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return fail(c, 400, "validation failed", parsed.error.issues);
    }

    const rotated = await rotateRefreshToken(db, parsed.data.refreshToken);
    if (!rotated) {
      return fail(c, 401, "invalid or expired refresh token");
    }

    return c.json(rotated);
  });

  app.post("/auth/logout", async (c) => {
    const parsed = RefreshBody.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return fail(c, 400, "validation failed", parsed.error.issues);
    }

    await revokeRefreshToken(db, parsed.data.refreshToken);
    return c.json({ ok: true });
  });

  // ── Auth middleware: /api/* altındaki her route için ───────────────────
  app.use("/api/*", requireAuth(db));

  // ── Bonus 3: GET /api/me/summary (Tek SQL sorgusu, N+1 yok) ─────────────
  app.get("/api/me/summary", async (c) => {
    const userId = c.get("userId");

    const [row] = await db.db
      .select({
        total: sql<number>`count(*)`,
        todo: sql<
          number
        >`coalesce(sum(case when ${tasks.status} = 'todo' then 1 else 0 end), 0)`,
        inProgress: sql<
          number
        >`coalesce(sum(case when ${tasks.status} = 'in-progress' then 1 else 0 end), 0)`,
        done: sql<
          number
        >`coalesce(sum(case when ${tasks.status} = 'done' then 1 else 0 end), 0)`,
        low: sql<
          number
        >`coalesce(sum(case when ${tasks.priority} = 'low' then 1 else 0 end), 0)`,
        medium: sql<
          number
        >`coalesce(sum(case when ${tasks.priority} = 'medium' then 1 else 0 end), 0)`,
        high: sql<
          number
        >`coalesce(sum(case when ${tasks.priority} = 'high' then 1 else 0 end), 0)`,
      })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), isNull(tasks.deletedAt)));

    return c.json({
      total: Number(row?.total ?? 0),
      byStatus: {
        todo: Number(row?.todo ?? 0),
        "in-progress": Number(row?.inProgress ?? 0),
        done: Number(row?.done ?? 0),
      },
      byPriority: {
        low: Number(row?.low ?? 0),
        medium: Number(row?.medium ?? 0),
        high: Number(row?.high ?? 0),
      },
    });
  });

  // ── Bonus 9: Admin RBAC endpoint ────────────────────────────────────────
  app.get("/api/admin/tasks", requireAdmin(db), async (c) => {
    const page = Number(c.req.query("page") ?? "1");
    const limit = Number(c.req.query("limit") ?? "20");
    if (
      !Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 ||
      limit > 100
    ) {
      return fail(c, 400, "invalid pagination parameters");
    }

    const whereClause = isNull(tasks.deletedAt);
    const [countRow] = await db.db
      .select({ count: sql<number>`count(*)` })
      .from(tasks)
      .where(whereClause);
    const total = Number(countRow?.count ?? 0);

    const items = await db.db
      .select()
      .from(tasks)
      .where(whereClause)
      .orderBy(asc(tasks.id))
      .limit(limit)
      .offset((page - 1) * limit);

    return c.json({ items, page, limit, total });
  });

  // ── GET /api/tasks (aktif görevleri listeler, soft-deleted hariç) ───────
  app.get("/api/tasks", async (c) => {
    const userId = c.get("userId");
    const statusParam = c.req.query("status");
    const priorityParam = c.req.query("priority");
    const pageParam = c.req.query("page") ?? "1";
    const limitParam = c.req.query("limit") ?? "10";

    if (
      statusParam !== undefined &&
      !TASK_STATUSES.includes(statusParam as typeof TASK_STATUSES[number])
    ) {
      return fail(c, 400, "invalid status filter");
    }
    if (
      priorityParam !== undefined &&
      !TASK_PRIORITIES.includes(priorityParam as typeof TASK_PRIORITIES[number])
    ) {
      return fail(c, 400, "invalid priority filter");
    }

    const page = Number(pageParam);
    const limit = Number(limitParam);
    if (
      !Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 ||
      limit > 100
    ) {
      return fail(c, 400, "invalid pagination parameters");
    }

    const cacheKey = `u:${userId}:s=${statusParam ?? ""}:p=${
      priorityParam ?? ""
    }:pg=${page}:l=${limit}`;
    const cached = taskListCache.get(cacheKey);
    const now = Date.now();
    if (cached && now < cached.expiresAt) {
      c.header("X-Cache", "HIT");
      return c.json(cached.value);
    }

    const conditions = [eq(tasks.userId, userId), isNull(tasks.deletedAt)];
    if (statusParam !== undefined) {
      conditions.push(eq(tasks.status, statusParam as typeof TASK_STATUSES[number]));
    }
    if (priorityParam !== undefined) {
      conditions.push(
        eq(tasks.priority, priorityParam as typeof TASK_PRIORITIES[number]),
      );
    }

    const whereClause = and(...conditions);

    const [countRow] = await db.db
      .select({ count: sql<number>`count(*)` })
      .from(tasks)
      .where(whereClause);
    const total = Number(countRow?.count ?? 0);

    const items = await db.db
      .select()
      .from(tasks)
      .where(whereClause)
      .orderBy(asc(tasks.id))
      .limit(limit)
      .offset((page - 1) * limit);

    const payload = { items, page, limit, total };
    taskListCache.set(cacheKey, { value: payload, expiresAt: now + LIST_CACHE_TTL_MS });
    c.header("X-Cache", "MISS");
    return c.json(payload);
  });

  // ── POST /api/tasks ─────────────────────────────────────────────────────
  app.post("/api/tasks", async (c) => {
    const userId = c.get("userId");
    const parsed = CreateTaskBody.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return fail(c, 400, "validation failed", parsed.error.issues);
    }

    const [created] = await db.db
      .insert(tasks)
      .values({
        userId,
        title: parsed.data.title,
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.priority ? { priority: parsed.data.priority } : {}),
      })
      .returning();

    await invalidateTaskCaches(userId);
    broadcastTaskEvent(userId, {
      type: "task.created",
      taskId: created.id,
      task: created,
    });
    return c.json(created, 201);
  });

  // ── GET /api/tasks/:id (Bonus 16: Deno KV 60s cache) ────────────────────
  app.get("/api/tasks/:id", async (c) => {
    const userId = c.get("userId");
    const taskId = parseTaskId(c.req.param("id"));
    if (!taskId) return fail(c, 400, "invalid task id");

    const cachedTask = await getCachedTaskItem(taskId);
    if (cachedTask && cachedTask.deletedAt === null) {
      if (cachedTask.userId !== userId) {
        return fail(c, 403, "forbidden");
      }
      c.header("X-Cache", "HIT");
      return c.json(cachedTask);
    }

    const found = await findOwnedTask(taskId, userId);
    if (!found.ok) return fail(c, found.status, found.message);

    await setCachedTaskItem(found.task);
    c.header("X-Cache", "MISS");
    return c.json(found.task);
  });

  // ── PATCH & PUT /api/tasks/:id ──────────────────────────────────────────
  const handleUpdateTask = async (c: Context<Env>) => {
    const userId = c.get("userId");
    const taskId = parseTaskId(c.req.param("id"));
    if (!taskId) return fail(c, 400, "invalid task id");

    const found = await findOwnedTask(taskId, userId);
    if (!found.ok) return fail(c, found.status, found.message);

    const parsed = UpdateTaskBody.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return fail(c, 400, "validation failed", parsed.error.issues);
    }

    const updates: Partial<typeof tasks.$inferInsert> = {};
    if (parsed.data.title !== undefined) updates.title = parsed.data.title;
    if (parsed.data.status !== undefined) updates.status = parsed.data.status;
    if (parsed.data.priority !== undefined) updates.priority = parsed.data.priority;

    if (Object.keys(updates).length === 0) {
      return fail(c, 400, "no valid fields to update");
    }

    const [updated] = await db.db
      .update(tasks)
      .set(updates)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId), isNull(tasks.deletedAt)))
      .returning();

    await invalidateTaskCaches(userId, taskId);
    broadcastTaskEvent(userId, { type: "task.updated", taskId, task: updated });
    return c.json(updated);
  };

  app.patch("/api/tasks/:id", handleUpdateTask);
  app.put("/api/tasks/:id", handleUpdateTask);

  // ── DELETE /api/tasks/:id (Bonus 2: Soft delete) ────────────────────────
  app.delete("/api/tasks/:id", async (c) => {
    const userId = c.get("userId");
    const taskId = parseTaskId(c.req.param("id"));
    if (!taskId) return fail(c, 400, "invalid task id");

    const found = await findOwnedTask(taskId, userId);
    if (!found.ok) return fail(c, found.status, found.message);

    const nowSec = Math.floor(Date.now() / 1000);
    await db.db
      .update(tasks)
      .set({ deletedAt: nowSec })
      .where(
        and(eq(tasks.id, taskId), eq(tasks.userId, userId), isNull(tasks.deletedAt)),
      );

    await invalidateTaskCaches(userId, taskId);
    broadcastTaskEvent(userId, { type: "task.deleted", taskId });
    return c.json({ deleted: true, id: taskId });
  });

  // ── POST /api/tasks/:id/restore (Bonus 2: Restore soft-deleted task) ────
  app.post("/api/tasks/:id/restore", async (c) => {
    const userId = c.get("userId");
    const taskId = parseTaskId(c.req.param("id"));
    if (!taskId) return fail(c, 400, "invalid task id");

    const found = await findOwnedTask(taskId, userId, true);
    if (!found.ok) return fail(c, found.status, found.message);

    if (found.task.deletedAt === null) {
      return fail(c, 400, "task is not deleted");
    }

    const [restored] = await db.db
      .update(tasks)
      .set({ deletedAt: null })
      .where(
        and(eq(tasks.id, taskId), eq(tasks.userId, userId), isNotNull(tasks.deletedAt)),
      )
      .returning();

    await invalidateTaskCaches(userId, taskId);
    broadcastTaskEvent(userId, { type: "task.restored", taskId, task: restored });
    return c.json(restored);
  });

  // ── Bonus 14: File attachments (multipart/form-data) ────────────────────
  app.post("/api/tasks/:id/attachments", async (c) => {
    const userId = c.get("userId");
    const taskId = parseTaskId(c.req.param("id"));
    if (!taskId) return fail(c, 400, "invalid task id");

    const found = await findOwnedTask(taskId, userId);
    if (!found.ok) return fail(c, found.status, found.message);

    const formData = await c.req.formData().catch(() => null);
    const file = formData?.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return fail(c, 400, "non-empty file field is required");
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return fail(c, 400, "file exceeds 5MB limit");
    }

    await Deno.mkdir(uploadsDir, { recursive: true });
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "attachment.bin";
    const storagePath = `${uploadsDir}/${crypto.randomUUID()}-${safeName}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    await Deno.writeFile(storagePath, bytes);

    const [saved] = await db.db
      .insert(attachments)
      .values({
        taskId,
        userId,
        filename: file.name || safeName,
        contentType: file.type || "application/octet-stream",
        size: file.size,
        storagePath,
      })
      .returning();

    return c.json(
      {
        id: saved.id,
        taskId: saved.taskId,
        filename: saved.filename,
        contentType: saved.contentType,
        size: saved.size,
        createdAt: saved.createdAt,
      },
      201,
    );
  });

  app.get("/api/tasks/:id/attachments", async (c) => {
    const userId = c.get("userId");
    const taskId = parseTaskId(c.req.param("id"));
    if (!taskId) return fail(c, 400, "invalid task id");

    const found = await findOwnedTask(taskId, userId);
    if (!found.ok) return fail(c, found.status, found.message);

    const rows = await db.db
      .select({
        id: attachments.id,
        taskId: attachments.taskId,
        filename: attachments.filename,
        contentType: attachments.contentType,
        size: attachments.size,
        createdAt: attachments.createdAt,
      })
      .from(attachments)
      .where(and(eq(attachments.taskId, taskId), eq(attachments.userId, userId)))
      .orderBy(asc(attachments.id));

    return c.json({ items: rows });
  });

  app.get("/api/tasks/:id/attachments/:attachmentId", async (c) => {
    const userId = c.get("userId");
    const taskId = parseTaskId(c.req.param("id"));
    const attachmentId = parseTaskId(c.req.param("attachmentId"));
    if (!taskId || !attachmentId) return fail(c, 400, "invalid id");

    const found = await findOwnedTask(taskId, userId);
    if (!found.ok) return fail(c, found.status, found.message);

    const [item] = await db.db
      .select()
      .from(attachments)
      .where(
        and(
          eq(attachments.id, attachmentId),
          eq(attachments.taskId, taskId),
          eq(attachments.userId, userId),
        ),
      );

    if (!item) return fail(c, 404, "attachment not found");

    const fileBytes = await Deno.readFile(item.storagePath);
    return new Response(fileBytes, {
      status: 200,
      headers: {
        "Content-Type": item.contentType,
        "Content-Disposition": `attachment; filename="${item.filename}"`,
      },
    });
  });

  // ── 404 & Error handler ─────────────────────────────────────────────────
  app.notFound((c) => fail(c, 404, "not found"));
  app.onError((err, c) => {
    console.error("Unhandled error:", err);
    return fail(c, 500, "internal server error");
  });

  return app;
}
