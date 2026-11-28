// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { assertEquals, assertExists } from "@std/assert";
import { freshApp } from "./helpers.ts";

Deno.test("Bonus 10: X-Request-Id header and requestId in error bodies", async () => {
  const app = await freshApp();

  // 1. Otomatik üretilen X-Request-Id başlığı
  const okRes = await app.request("/health");
  assertEquals(okRes.status, 200);
  const generatedId = okRes.headers.get("X-Request-Id");
  assertExists(generatedId);

  // 2. İstemci X-Request-Id gönderirse aynı kimliği korur ve 404 gövdesine ekler
  const customId = "req-test-12345";
  const notFoundRes = await app.request("/non-existent", {
    headers: { "X-Request-Id": customId },
  });
  assertEquals(notFoundRes.status, 404);
  assertEquals(notFoundRes.headers.get("X-Request-Id"), customId);
  const notFoundBody = await notFoundRes.json();
  assertEquals(notFoundBody.requestId, customId);

  // 3. 401 unauthorized gövdesinde de requestId bulunur
  const unauthRes = await app.request("/api/tasks");
  assertEquals(unauthRes.status, 401);
  const unauthHeaderId = unauthRes.headers.get("X-Request-Id");
  assertExists(unauthHeaderId);
  const unauthBody = await unauthRes.json();
  assertEquals(unauthBody.requestId, unauthHeaderId);
});

Deno.test("Bonus 10: emits single-line JSON log per request", async () => {
  const app = await freshApp();
  const captured: string[] = [];
  const originalLog = console.log;
  console.log = (...args: unknown[]) => {
    captured.push(args.map(String).join(" "));
  };

  try {
    await app.request("/health", { headers: { "X-Request-Id": "log-check-1" } });
  } finally {
    console.log = originalLog;
  }

  const logLine = captured.find((line) => line.includes("log-check-1"));
  assertExists(logLine);
  const parsed = JSON.parse(logLine);
  assertEquals(parsed.requestId, "log-check-1");
  assertEquals(parsed.method, "GET");
  assertEquals(parsed.path, "/health");
  assertEquals(parsed.status, 200);
  assertEquals(typeof parsed.durationMs, "number");
});
