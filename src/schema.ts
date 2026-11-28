// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

// Users table (Bonus 9: RBAC role support)
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["user", "admin"] }).notNull().default("user"),
  createdAt: integer("created_at").notNull().default(sql`(strftime('%s','now'))`),
});

// Sessions / Refresh tokens table (Bonus 7)
export const sessions = sqliteTable("sessions", {
  token: text("token").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  expiresAt: integer("expires_at").notNull(),
});

// Tasks table (Bonus 1: dueDate migration, Bonus 2: soft delete, Bonus 4: index)
export const tasks = sqliteTable(
  "tasks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull().references(() => users.id),
    title: text("title").notNull(),
    status: text("status", { enum: ["todo", "in-progress", "done"] })
      .notNull()
      .default("todo"),
    priority: text("priority", { enum: ["low", "medium", "high"] })
      .notNull()
      .default("medium"),
    dueDate: integer("due_date"),
    deletedAt: integer("deleted_at"),
    createdAt: integer("created_at").notNull().default(sql`(strftime('%s','now'))`),
  },
  (table) => [
    index("idx_tasks_user_deleted_status").on(
      table.userId,
      table.deletedAt,
      table.status,
    ),
  ],
);

// Attachments table (Bonus 12: task file uploads)
export const attachments = sqliteTable(
  "attachments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    taskId: integer("task_id").notNull().references(() => tasks.id),
    userId: integer("user_id").notNull().references(() => users.id),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    storagePath: text("storage_path").notNull(),
    createdAt: integer("created_at").notNull().default(sql`(strftime('%s','now'))`),
  },
  (table) => [index("idx_attachments_task_id").on(table.taskId)],
);
