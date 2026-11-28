// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { assertEquals, assertExists } from "@std/assert";
import { freshApp } from "./helpers.ts";
import { createDb, migrate } from "../src/db.ts";
import { createApp } from "../src/app.ts";

Deno.test("Bonus 15: rate limits /auth/login after 5 failed attempts with 429 and Retry-After", async () => {
  const app = await freshApp();

  await app.request("/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "rate@example.com", password: "password123" }),
  });

  // İlk 5 hatalı deneme 401 döner
  for (let i = 0; i < 5; i++) {
    const res = await app.request("/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "10.0.0.1",
      },
      body: JSON.stringify({ email: "rate@example.com", password: "wrong-password" }),
    });
    assertEquals(res.status, 401);
  }

  // 6. deneme 429 + Retry-After döner
  const blockedRes = await app.request("/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": "10.0.0.1",
    },
    body: JSON.stringify({ email: "rate@example.com", password: "password123" }),
  });
  assertEquals(blockedRes.status, 429);
  const retryAfter = blockedRes.headers.get("Retry-After");
  assertExists(retryAfter);
  assertEquals(Number(retryAfter) >= 1, true);

  // Farklı IP etkilenmez ve doğru şifreyle giriş yapabilir
  const otherIpRes = await app.request("/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": "10.0.0.2",
    },
    body: JSON.stringify({ email: "rate@example.com", password: "password123" }),
  });
  assertEquals(otherIpRes.status, 200);
});

Deno.test("Bonus 16: Deno KV caches GET /api/tasks/:id and invalidates on PATCH and DELETE", async () => {
  const file = await Deno.makeTempFile({ suffix: ".db" });
  const db = createDb(`file:${file}`);
  await migrate(db);
  const kv = await Deno.openKv(":memory:");

  try {
    const app = createApp(db, { kv, cacheTtlMs: 60_000 });

    // Kullanıcı 1 ve Kullanıcı 2 oluştur
    await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "kv1@example.com", password: "password123" }),
    });
    const login1 = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "kv1@example.com", password: "password123" }),
    });
    const { token: token1 } = await login1.json();

    await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "kv2@example.com", password: "password123" }),
    });
    const login2 = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "kv2@example.com", password: "password123" }),
    });
    const { token: token2 } = await login2.json();

    // Görev oluştur
    const createRes = await app.request("/api/tasks", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token1}`,
      },
      body: JSON.stringify({ title: "KV Cache Testi" }),
    });
    assertEquals(createRes.status, 201);
    const created = await createRes.json();

    // İlk GET -> MISS (Deno KV'ye yazılır)
    const get1 = await app.request(`/api/tasks/${created.id}`, {
      headers: { authorization: `Bearer ${token1}` },
    });
    assertEquals(get1.status, 200);
    assertEquals(get1.headers.get("X-Cache"), "MISS");

    // İkinci GET -> HIT (Deno KV'den döner)
    const get2 = await app.request(`/api/tasks/${created.id}`, {
      headers: { authorization: `Bearer ${token1}` },
    });
    assertEquals(get2.status, 200);
    assertEquals(get2.headers.get("X-Cache"), "HIT");

    // Başka kullanıcı önbellekteki göreve erişemez (403)
    const forbiddenGet = await app.request(`/api/tasks/${created.id}`, {
      headers: { authorization: `Bearer ${token2}` },
    });
    assertEquals(forbiddenGet.status, 403);

    // PATCH önbelleği temizler -> sonraki GET tekrar MISS olur
    const patchRes = await app.request(`/api/tasks/${created.id}`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token1}`,
      },
      body: JSON.stringify({ status: "done" }),
    });
    assertEquals(patchRes.status, 200);

    const get3 = await app.request(`/api/tasks/${created.id}`, {
      headers: { authorization: `Bearer ${token1}` },
    });
    assertEquals(get3.status, 200);
    assertEquals(get3.headers.get("X-Cache"), "MISS");
    assertEquals((await get3.json()).status, "done");

    // DELETE önbelleği temizler -> sonraki GET 404 döner
    const delRes = await app.request(`/api/tasks/${created.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token1}` },
    });
    assertEquals(delRes.status, 200);

    const get4 = await app.request(`/api/tasks/${created.id}`, {
      headers: { authorization: `Bearer ${token1}` },
    });
    assertEquals(get4.status, 404);
  } finally {
    kv.close();
    db.client.close();
  }
});
