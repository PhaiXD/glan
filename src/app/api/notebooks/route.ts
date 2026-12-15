import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/id";
import type { NotebookSummary } from "@/lib/types";

const createSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  emoji: z.string().trim().min(1).max(8).optional(),
  language: z.enum(["en", "th"]).optional(),
});

export async function GET() {
  const db = await getDb();
  const rows = await db.select().from(schema.notebooks).orderBy(desc(schema.notebooks.updatedAt));

  const srcCounts = await db
    .select({
      notebookId: schema.sources.notebookId,
      count: sql<number>`count(*)`,
    })
    .from(schema.sources)
    .groupBy(schema.sources.notebookId);

  const cpStats = await db
    .select({
      notebookId: schema.checkpoints.notebookId,
      total: sql<number>`count(*)`,
      mastered: sql<number>`sum(case when ${schema.checkpoints.status} = 'mastered' then 1 else 0 end)`,
    })
    .from(schema.checkpoints)
    .groupBy(schema.checkpoints.notebookId);

  const srcMap = new Map(srcCounts.map((r) => [r.notebookId, Number(r.count)]));
  const cpMap = new Map(
    cpStats.map((r) => [r.notebookId, { total: Number(r.total), mastered: Number(r.mastered ?? 0) }]),
  );

  const result: NotebookSummary[] = rows.map((nb) => {
    const cp = cpMap.get(nb.id) ?? { total: 0, mastered: 0 };
    return {
      id: nb.id,
      title: nb.title,
      emoji: nb.emoji,
      language: nb.language === "th" ? "th" : "en",
      syllabusStatus: nb.syllabusStatus as NotebookSummary["syllabusStatus"],
      sourceCount: srcMap.get(nb.id) ?? 0,
      masteredCount: cp.mastered,
      totalCheckpoints: cp.total,
      createdAt: nb.createdAt,
      updatedAt: nb.updatedAt,
    };
  });

  return NextResponse.json({ notebooks: result });
}

export async function POST(req: Request) {
  const raw = await req.json().catch(() => ({}));
  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid notebook data" }, { status: 400 });
  }
  const db = await getDb();
  const id = newId();
  const now = Date.now();
  const notebook = {
    id,
    title: parsed.data.title || "Untitled notebook",
    emoji: parsed.data.emoji || "📘",
    language: parsed.data.language || "en",
    syllabusStatus: "none",
    syllabusError: null,
    activeCheckpointId: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(schema.notebooks).values(notebook);
  await db.insert(schema.notes).values({ notebookId: id, content: "", updatedAt: now });

  return NextResponse.json({ notebook }, { status: 201 });
}
