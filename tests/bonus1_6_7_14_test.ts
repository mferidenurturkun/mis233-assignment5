// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { assertEquals, assertExists } from "@std/assert";
import drizzleConfig from "../drizzle.config.ts";
import { verifyJwt } from "../src/auth.ts";
import { createDb, migrate } from "../src/db.ts";
import { createApp } from "../src/app.ts";
import { Pool } from "../src/pool.ts";
import { freshApp } from "./helpers.ts";

Deno.test("Bonus 1: drizzle.config.ts and two SQL migration files are present", async () => {
  assertEquals(drizzleConfig.schema, "./src/schema.ts");
  assertEquals(drizzleConfig.out, "./drizzle");
  assertEquals(drizzleConfig.dialect, "sqlite");

  const sql0 = await Deno.readTextFile("./drizzle/0000_init.sql");
  const sql1 = await Deno.readTextFile("./drizzle/0001_due_date.sql");
  assertEquals(sql0.includes("CREATE TABLE IF NOT EXISTS tasks"), true);
  assertEquals(sql1.includes("ADD COLUMN due_date"), true);
});

Deno.test("Bonus 6 (Option B): Pool<T> caps concurrency at 3 across 20 concurrent jobs", async () => {
  const pool = new Pool([1, 2, 3]);
  let active = 0;
  let maxObserved = 0;

  const jobs = Array.from({ length: 20 }, (_, i) =>
    pool.use(async (connId) => {
      active += 1;
      if (active > maxObserved) maxObserved = active;
      await new Promise((r) => setTimeout(r, 10));
      active -= 1;
      return `${connId}-${i}`;
    }));

  const results = await Promise.all(jobs);
  assertEquals(results.length, 20);
  assertEquals(maxObserved, 3);
});

Deno.test("Bonus 7: JWT authentication, refresh token rotation, and logout revocation", async () => {
  const app = await freshApp();

  await app.request("/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "jwt@example.com", password: "password123" }),
  });

  const loginRes = await app.request("/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "jwt@example.com", password: "password123" }),
  });
  assertEquals(loginRes.status, 200);
  const { token, refreshToken } = await loginRes.json();

  // 1. Dönen token 3 parçalı geçerli bir JWT'dir
  assertEquals(token.split(".").length, 3);
  const verifiedUserId = await verifyJwt(token);
  assertExists(verifiedUserId);

  // 2. Refresh token ile yeni token çifti alınır ve eski refresh token iptal edilir
  const refreshRes = await app.request("/auth/refresh", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  assertEquals(refreshRes.status, 200);
  const rotated = await refreshRes.json();
  assertEquals(rotated.token.split(".").length, 3);
  assertEquals(rotated.refreshToken !== refreshToken, true);

  // Eski refresh token tekrar kullanılamaz (401)
  const replayRes = await app.request("/auth/refresh", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  assertEquals(replayRes.status, 401);

  // 3. Logout yeni refresh token'ı iptal eder
  const logoutRes = await app.request("/auth/logout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken: rotated.refreshToken }),
  });
  assertEquals(logoutRes.status, 200);

  const afterLogoutRes = await app.request("/auth/refresh", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken: rotated.refreshToken }),
  });
  assertEquals(afterLogoutRes.status, 401);
});

Deno.test("Bonus 12: upload, list, and download task file attachments", async () => {
  const dbFile = await Deno.makeTempFile({ suffix: ".db" });
  const uploadsDir = await Deno.makeTempDir();
  const db = createDb(`file:${dbFile}`);

  try {
    await migrate(db);
    const app = createApp(db, { uploadsDir });

    await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "files@example.com", password: "password123" }),
    });
    const loginRes = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "files@example.com", password: "password123" }),
    });
    const { token } = await loginRes.json();

    const taskRes = await app.request("/api/tasks", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: "Task with attachment" }),
    });
    const task = await taskRes.json();

    const form = new FormData();
    form.append(
      "file",
      new File(["Merhaba MIS 233!"], "notlar.txt", { type: "text/plain" }),
    );

    const uploadRes = await app.request(`/api/tasks/${task.id}/attachments`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });
    assertEquals(uploadRes.status, 201);
    const uploaded = await uploadRes.json();
    assertEquals(uploaded.filename, "notlar.txt");

    const listRes = await app.request(`/api/tasks/${task.id}/attachments`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assertEquals(listRes.status, 200);
    const listBody = await listRes.json();
    assertEquals(listBody.items.length, 1);

    const downloadRes = await app.request(
      `/api/tasks/${task.id}/attachments/${uploaded.id}`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    assertEquals(downloadRes.status, 200);
    assertEquals(await downloadRes.text(), "Merhaba MIS 233!");
  } finally {
    db.client.close();
    await Deno.remove(uploadsDir, { recursive: true });
  }
});
