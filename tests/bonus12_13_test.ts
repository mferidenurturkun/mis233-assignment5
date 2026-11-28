// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { assertEquals } from "@std/assert";
import { cleanupExpiredData } from "../src/cleanup.ts";
import { createDb, migrate } from "../src/db.ts";
import { createApp } from "../src/app.ts";

Deno.test("Bonus 12: cleanupExpiredData removes expired sessions and old soft-deleted tasks", async () => {
  const file = await Deno.makeTempFile({ suffix: ".db" });
  const db = createDb(`file:${file}`);

  try {
    await migrate(db);
    await db.client.execute(
      "INSERT INTO users (id, email, password_hash) VALUES (1, 'cron@example.com', 'hash')",
    );
    // Süresi dolmuş ve geçerli iki oturum ekle
    await db.client.execute(
      "INSERT INTO sessions (token, user_id, expires_at) VALUES ('expired-tok', 1, strftime('%s','now') - 60)",
    );
    await db.client.execute(
      "INSERT INTO sessions (token, user_id, expires_at) VALUES ('valid-tok', 1, strftime('%s','now') + 3600)",
    );

    // 40 gün önce silinmiş bir görev ve aktif bir görev ekle
    await db.client.execute(
      "INSERT INTO tasks (id, user_id, title, deleted_at) VALUES (1, 1, 'Old deleted', strftime('%s','now') - 40 * 86400)",
    );
    await db.client.execute(
      "INSERT INTO tasks (id, user_id, title, deleted_at) VALUES (2, 1, 'Active task', NULL)",
    );

    const result = await cleanupExpiredData(db);
    assertEquals(result.deletedSessions, 1);
    assertEquals(result.purgedTasks, 1);

    const remainingSessions = await db.client.execute("SELECT token FROM sessions");
    assertEquals(remainingSessions.rows.length, 1);
    assertEquals(remainingSessions.rows[0].token, "valid-tok");

    const remainingTasks = await db.client.execute("SELECT id FROM tasks");
    assertEquals(remainingTasks.rows.length, 1);
    assertEquals(Number(remainingTasks.rows[0].id), 2);
  } finally {
    db.client.close();
  }
});

Deno.test("Bonus 13: WebSocket /ws broadcasts task.created event to authenticated user", async () => {
  const file = await Deno.makeTempFile({ suffix: ".db" });
  const db = createDb(`file:${file}`);
  await migrate(db);
  const app = createApp(db);

  const server = Deno.serve({ port: 0, hostname: "127.0.0.1" }, app.fetch);
  const port = server.addr.port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await fetch(`${baseUrl}/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "ws@example.com", password: "password123" }),
    });
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "ws@example.com", password: "password123" }),
    });
    const { token } = await loginRes.json();

    const received: Record<string, unknown>[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);

    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = (e) => reject(e);
    });

    const gotCreatedEvent = new Promise<void>((resolve) => {
      ws.onmessage = (ev) => {
        const msg = JSON.parse(String(ev.data));
        received.push(msg);
        if (msg.type === "task.created") resolve();
      };
    });

    const createRes = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: "Realtime Task" }),
    });
    assertEquals(createRes.status, 201);
    await createRes.body?.cancel();

    await gotCreatedEvent;
    assertEquals(received.some((m) => m.type === "task.created"), true);

    ws.close();
    await new Promise((r) => setTimeout(r, 30));
  } finally {
    await server.shutdown();
    db.client.close();
  }
});
