// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { assertEquals, assertStringIncludes } from "@std/assert";
import { createDb, migrate } from "../src/db.ts";
import { createApp } from "../src/app.ts";
import { seedDatabase } from "../src/seed.ts";
import { freshApp } from "./helpers.ts";

Deno.test("Bonus 2: transactional register with welcomeTask, soft delete, and restore", async () => {
  const app = await freshApp();

  // Transaction ile kullanıcı + hoş geldin görevi birlikte oluşturulur
  const regRes = await app.request("/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "welcome@example.com",
      password: "password123",
      welcomeTask: true,
    }),
  });
  assertEquals(regRes.status, 201);

  const loginRes = await app.request("/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "welcome@example.com", password: "password123" }),
  });
  const { token } = await loginRes.json();

  // Hoş geldin görevi listede görünür
  const list1 = await app.request("/api/tasks", {
    headers: { authorization: `Bearer ${token}` },
  });
  const list1Body = await list1.json();
  assertEquals(list1Body.total, 1);
  const taskId = list1Body.items[0].id;

  // Soft delete -> listeden ve GET /api/tasks/:id'den gizlenir
  const delRes = await app.request(`/api/tasks/${taskId}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(delRes.status, 200);

  const getDeleted = await app.request(`/api/tasks/${taskId}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(getDeleted.status, 404);

  const listAfterDelete = await app.request("/api/tasks", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals((await listAfterDelete.json()).total, 0);

  // Restore -> görev geri gelir
  const restoreRes = await app.request(`/api/tasks/${taskId}/restore`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(restoreRes.status, 200);
  const restored = await restoreRes.json();
  assertEquals(restored.deletedAt, null);

  const listAfterRestore = await app.request("/api/tasks", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals((await listAfterRestore.json()).total, 1);
});

Deno.test("Bonus 3: GET /api/me/summary returns aggregated counts in a single query", async () => {
  const app = await freshApp();

  await app.request("/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "summary@example.com", password: "password123" }),
  });
  const loginRes = await app.request("/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "summary@example.com", password: "password123" }),
  });
  const { token } = await loginRes.json();

  const samples = [
    { title: "T1", status: "todo", priority: "high" },
    { title: "T2", status: "todo", priority: "low" },
    { title: "T3", status: "in-progress", priority: "medium" },
    { title: "T4", status: "done", priority: "high" },
  ];

  for (const item of samples) {
    await app.request("/api/tasks", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(item),
    });
  }

  const summaryRes = await app.request("/api/me/summary", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(summaryRes.status, 200);
  assertEquals(await summaryRes.json(), {
    total: 4,
    byStatus: { todo: 2, "in-progress": 1, done: 1 },
    byPriority: { low: 1, medium: 1, high: 2 },
  });
});

Deno.test("Bonus 4: EXPLAIN QUERY PLAN uses composite index idx_tasks_user_deleted_status", async () => {
  const file = await Deno.makeTempFile({ suffix: ".db" });
  const db = createDb(`file:${file}`);
  try {
    await migrate(db);
    const plan = await db.client.execute(
      "EXPLAIN QUERY PLAN SELECT * FROM tasks WHERE user_id = 1 AND deleted_at IS NULL AND status = 'todo'",
    );
    const details = plan.rows.map((r) => String(r.detail)).join(" ");
    assertStringIncludes(details, "idx_tasks_user_deleted_status");
  } finally {
    db.client.close();
  }
});

Deno.test("Bonus 5 & 9: seed script populates admin/demo users and RBAC restricts /api/admin/tasks", async () => {
  const file = await Deno.makeTempFile({ suffix: ".db" });
  const db = createDb(`file:${file}`);
  try {
    await seedDatabase(db);
    const app = createApp(db);

    // Normal demo kullanıcısı admin rotasına erişemez (403)
    const demoLogin = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "demo@example.com", password: "password123" }),
    });
    const { token: demoToken } = await demoLogin.json();

    const forbiddenAdmin = await app.request("/api/admin/tasks", {
      headers: { authorization: `Bearer ${demoToken}` },
    });
    assertEquals(forbiddenAdmin.status, 403);

    // Admin kullanıcısı tüm aktif görevleri görebilir (200)
    const adminLogin = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@example.com", password: "admin12345" }),
    });
    const { token: adminToken } = await adminLogin.json();

    const adminTasksRes = await app.request("/api/admin/tasks", {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assertEquals(adminTasksRes.status, 200);
    const adminBody = await adminTasksRes.json();
    assertEquals(adminBody.total, 3);
  } finally {
    db.client.close();
  }
});

