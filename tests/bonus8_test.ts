// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { assertEquals, assertStringIncludes } from "@std/assert";
import { freshApp } from "./helpers.ts";

Deno.test("Bonus 8: GET /openapi.json returns OpenAPI 3.0 spec generated from Zod schemas", async () => {
  const app = await freshApp();
  const res = await app.request("/openapi.json");
  assertEquals(res.status, 200);

  const spec = await res.json();
  assertEquals(spec.openapi, "3.0.0");
  assertEquals(spec.info.title, "Tasks API");

  // Zod şemalarından üretilen alanları doğrula
  assertEquals(spec.components.schemas.Credentials.required, ["email", "password"]);
  assertEquals(spec.components.schemas.Credentials.properties.password.minLength, 8);
  assertEquals(spec.components.schemas.CreateTask.required, ["title"]);
  assertEquals(Boolean(spec.paths["/api/tasks"]), true);
  assertEquals(Boolean(spec.paths["/api/tasks/{id}"]), true);
});

Deno.test("Bonus 8: GET /docs serves Swagger UI HTML pointing to /openapi.json", async () => {
  const app = await freshApp();
  const res = await app.request("/docs");
  assertEquals(res.status, 200);
  assertStringIncludes(res.headers.get("content-type") ?? "", "text/html");

  const html = await res.text();
  assertStringIncludes(html, "SwaggerUIBundle");
  assertStringIncludes(html, "/openapi.json");
});
