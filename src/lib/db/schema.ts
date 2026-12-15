import { sqliteTable, text, integer, real, index, primaryKey } from "drizzle-orm/sqlite-core";

const now = () => Date.now();

export const notebooks = sqliteTable("notebooks", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  emoji: text("emoji").notNull().default("📘"),
  language: text("language").notNull().default("en"), // tutor language: en | th
  syllabusStatus: text("syllabus_status").notNull().default("none"), // none | generating | ready | error
  syllabusError: text("syllabus_error"),
  activeCheckpointId: text("active_checkpoint_id"),
  createdAt: integer("created_at").notNull().$defaultFn(now),
  updatedAt: integer("updated_at").notNull().$defaultFn(now),
});

export const sources = sqliteTable(
  "sources",
  {
    id: text("id").primaryKey(),
    notebookId: text("notebook_id").notNull(),
    name: text("name").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull().default(0),
    storageUrl: text("storage_url"), // blob URL or local:// path; null for pasted text
    rawText: text("raw_text"), // pasted text
    status: text("status").notNull().default("uploaded"), // uploaded | processing | ready | error
    error: text("error"),
    markdown: text("markdown"),
    createdAt: integer("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("sources_nb").on(t.notebookId)],
);

export const sourceSections = sqliteTable(
  "source_sections",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id").notNull(),
    notebookId: text("notebook_id").notNull(),
    idx: integer("idx").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
  },
  (t) => [index("sections_nb").on(t.notebookId), index("sections_src").on(t.sourceId)],
);

export const modules = sqliteTable(
  "modules",
  {
    id: text("id").primaryKey(),
    notebookId: text("notebook_id").notNull(),
    idx: integer("idx").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
  },
  (t) => [index("modules_nb").on(t.notebookId)],
);

export const checkpoints = sqliteTable(
  "checkpoints",
  {
    id: text("id").primaryKey(),
    notebookId: text("notebook_id").notNull(),
    moduleId: text("module_id").notNull(),
    idx: integer("idx").notNull(), // global order within notebook
    title: text("title").notNull(),
    objective: text("objective").notNull(),
    keyPoints: text("key_points", { mode: "json" }).$type<string[]>().notNull().default([]),
    sectionIds: text("section_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
    masteryCriteria: text("mastery_criteria").notNull().default(""), // HIDDEN: never sent to client
    status: text("status").notNull().default("pending"), // pending | mastered | skipped
    attempts: integer("attempts").notNull().default(0),
    masteredAt: integer("mastered_at"),
  },
  (t) => [index("checkpoints_nb").on(t.notebookId)],
);

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    notebookId: text("notebook_id").notNull(),
    checkpointId: text("checkpoint_id"),
    role: text("role").notNull(), // user | tutor | system
    kind: text("kind").notNull().default("text"), // text | verdict | event
    content: text("content").notNull().default(""),
    meta: text("meta", { mode: "json" }).$type<Record<string, unknown>>(),
    createdAt: integer("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("messages_nb").on(t.notebookId, t.createdAt)],
);

export const checks = sqliteTable(
  "checks",
  {
    id: text("id").primaryKey(),
    notebookId: text("notebook_id").notNull(),
    checkpointId: text("checkpoint_id").notNull(),
    purpose: text("purpose").notNull().default("gate"), // gate | testout | review
    question: text("question").notNull(),
    expectedAnswer: text("expected_answer").notNull(), // HIDDEN
    rubric: text("rubric").notNull(), // HIDDEN
    mode: text("mode").notNull().default("text"), // text | whiteboard
    status: text("status").notNull().default("open"), // open | passed | closed
    attempts: integer("attempts").notNull().default(0),
    hintLevel: integer("hint_level").notNull().default(0),
    createdAt: integer("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("checks_nb").on(t.notebookId)],
);

export const boards = sqliteTable(
  "boards",
  {
    notebookId: text("notebook_id").notNull(),
    boardKey: text("board_key").notNull(), // checkpoint id or "free"
    scene: text("scene", { mode: "json" }).$type<Record<string, unknown>>(),
    updatedAt: integer("updated_at").notNull().$defaultFn(now),
  },
  (t) => [primaryKey({ columns: [t.notebookId, t.boardKey] })],
);

export const notes = sqliteTable("notes", {
  notebookId: text("notebook_id").primaryKey(),
  content: text("content").notNull().default(""),
  updatedAt: integer("updated_at").notNull().$defaultFn(now),
});

export const flashcards = sqliteTable(
  "flashcards",
  {
    id: text("id").primaryKey(),
    notebookId: text("notebook_id").notNull(),
    checkpointId: text("checkpoint_id"),
    front: text("front").notNull(),
    back: text("back").notNull(),
    origin: text("origin").notNull().default("ai"), // ai | user
    fsrs: text("fsrs", { mode: "json" }).$type<Record<string, unknown>>(),
    due: integer("due").notNull().$defaultFn(now),
    createdAt: integer("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("flashcards_nb").on(t.notebookId, t.due)],
);

export const quizzes = sqliteTable(
  "quizzes",
  {
    id: text("id").primaryKey(),
    notebookId: text("notebook_id").notNull(),
    scope: text("scope").notNull(), // checkpoint | module | all
    title: text("title").notNull(),
    questions: text("questions", { mode: "json" }).$type<unknown[]>().notNull(),
    createdAt: integer("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("quizzes_nb").on(t.notebookId)],
);

export const quizAttempts = sqliteTable("quiz_attempts", {
  id: text("id").primaryKey(),
  quizId: text("quiz_id").notNull(),
  notebookId: text("notebook_id").notNull(),
  answers: text("answers", { mode: "json" }).$type<unknown[]>().notNull(),
  score: real("score").notNull(),
  total: integer("total").notNull(),
  weakCheckpointIds: text("weak_checkpoint_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
  createdAt: integer("created_at").notNull().$defaultFn(now),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
