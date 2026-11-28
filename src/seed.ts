// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { eq } from "drizzle-orm";
import { config } from "./config.ts";
import { createDb, type Db, migrate } from "./db.ts";
import { hashPassword } from "./auth.ts";
import { tasks, users } from "./schema.ts";

export async function seedDatabase(db: Db) {
  await migrate(db);

  // 1. Admin kullanıcısı oluştur (varsa tekrar ekleme)
  let [adminUser] = await db.db
    .select()
    .from(users)
    .where(eq(users.email, "admin@example.com"));

  if (!adminUser) {
    const adminHash = await hashPassword("admin12345");
    [adminUser] = await db.db
      .insert(users)
      .values({ email: "admin@example.com", passwordHash: adminHash, role: "admin" })
      .returning();
  }

  // 2. Demo kullanıcısı + örnek görevler oluştur
  let [demoUser] = await db.db
    .select()
    .from(users)
    .where(eq(users.email, "demo@example.com"));

  if (!demoUser) {
    const demoHash = await hashPassword("password123");
    [demoUser] = await db.db
      .insert(users)
      .values({ email: "demo@example.com", passwordHash: demoHash, role: "user" })
      .returning();

    await db.db.insert(tasks).values([
      {
        userId: demoUser.id,
        title: "MIS 233 backend ödevini gözden geçir",
        status: "done",
        priority: "high",
      },
      {
        userId: demoUser.id,
        title: "Swagger UI üzerinden uç noktaları test et",
        status: "in-progress",
        priority: "medium",
      },
      {
        userId: demoUser.id,
        title: "Docker imajını derle",
        status: "todo",
        priority: "low",
      },
    ]);
  }

  return { adminId: adminUser.id, demoId: demoUser.id };
}

if (import.meta.main) {
  const db = createDb(config.DATABASE_URL);
  try {
    const result = await seedDatabase(db);
    console.log("Seed completed:", result);
  } finally {
    db.client.close();
  }
}
