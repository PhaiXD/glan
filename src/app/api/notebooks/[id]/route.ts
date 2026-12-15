import { NextResponse } from "next/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import type { NotebookWorkspaceData, PublicCheck, PublicCheckpoint } from "@/lib/types";

const patchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  emoji: z.string().trim().min(1).max(8).optional(),
  language: z.enum(["en", "th"]).optional(),
  activeCheckpointId: z.string().nullable().optional(),
});

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const db = await getDb();

  const [nb] = await db.select().from(schema.notebooks).where(eq(schema.notebooks.id, id));
  if (!nb) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const [srcRows, modRows, cpRows, msgRows, openChecks, noteRow] = await Promise.all([
    db.select().from(schema.sources).where(eq(schema.sources.notebookId, id)).orderBy(asc(schema.sources.createdAt)),
    db.select().from(schema.modules).where(eq(schema.modules.notebookId, id)).orderBy(asc(schema.modules.idx)),
    db.select().from(schema.checkpoints).where(eq(schema.checkpoints.notebookId, id)).orderBy(asc(schema.checkpoints.idx)),
    db.select().from(schema.messages).where(eq(schema.messages.notebookId, id)).orderBy(asc(schema.messages.createdAt)),
    db
      .select()
      .from(schema.checks)
      .where(and(eq(schema.checks.notebookId, id), eq(schema.checks.status, "open")))
      .orderBy(desc(schema.checks.createdAt))
      .limit(1),
    db.select().from(schema.notes).where(eq(schema.notes.notebookId, id)).limit(1),
  ]);

  // Strip server-only grading rubrics and expected answers before sending to client.
  const publicCheckpoints: PublicCheckpoint[] = cpRows.map((c) => ({
    id: c.id,
    notebookId: c.notebookId,
    moduleId: c.moduleId,
    idx: c.idx,
    title: c.title,
    objective: c.objective,
    keyPoints: Array.isArray(c.keyPoints) ? c.keyPoints : [],
    sectionIds: Array.isArray(c.sectionIds) ? c.sectionIds : [],
    status: c.status as PublicCheckpoint["status"],
    attempts: c.attempts,
    masteredAt: c.masteredAt,
  }));

  const rawCheck = openChecks[0];
  const activeCheck: PublicCheck | null = rawCheck
    ? {
        id: rawCheck.id,
        checkpointId: rawCheck.checkpointId,
        purpose: rawCheck.purpose as PublicCheck["purpose"],
        question: rawCheck.question,
        mode: rawCheck.mode as PublicCheck["mode"],
        status: rawCheck.status as PublicCheck["status"],
        attempts: rawCheck.attempts,
        hintLevel: rawCheck.hintLevel,
        createdAt: rawCheck.createdAt,
      }
    : null;

  const data: NotebookWorkspaceData = {
    notebook: {
      id: nb.id,
      title: nb.title,
      emoji: nb.emoji,
      language: nb.language === "th" ? "th" : "en",
      syllabusStatus: nb.syllabusStatus as NotebookWorkspaceData["notebook"]["syllabusStatus"],
      syllabusError: nb.syllabusError,
      activeCheckpointId: nb.activeCheckpointId,
      createdAt: nb.createdAt,
      updatedAt: nb.updatedAt,
    },
    sources: srcRows.map((s) => ({
      id: s.id,
      notebookId: s.notebookId,
      name: s.name,
      mime: s.mime,
      size: s.size,
      status: s.status as NotebookWorkspaceData["sources"][number]["status"],
      error: s.error,
      markdown: s.markdown,
      createdAt: s.createdAt,
    })),
    modules: modRows,
    checkpoints: publicCheckpoints,
    activeCheck,
    messages: msgRows.map((m) => ({
      id: m.id,
      notebookId: m.notebookId,
      checkpointId: m.checkpointId,
      role: m.role as "user" | "tutor" | "system",
      kind: m.kind as "text" | "verdict" | "event",
      content: m.content,
      meta: m.meta ?? null,
      createdAt: m.createdAt,
    })),
    noteContent: noteRow[0]?.content ?? "",
  };

  return NextResponse.json(data);
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid update" }, { status: 400 });

  const db = await getDb();
  const updates: Record<string, unknown> = { updatedAt: Date.now() };
  if (parsed.data.title !== undefined) updates.title = parsed.data.title;
  if (parsed.data.emoji !== undefined) updates.emoji = parsed.data.emoji;
  if (parsed.data.language !== undefined) updates.language = parsed.data.language;
  if (parsed.data.activeCheckpointId !== undefined) updates.activeCheckpointId = parsed.data.activeCheckpointId;

  await db.update(schema.notebooks).set(updates).where(eq(schema.notebooks.id, id));
  const [nb] = await db.select().from(schema.notebooks).where(eq(schema.notebooks.id, id));
  if (!nb) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ notebook: nb });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const db = await getDb();

  // Delete all notebook-scoped records
  await Promise.all([
    db.delete(schema.sourceSections).where(eq(schema.sourceSections.notebookId, id)),
    db.delete(schema.sources).where(eq(schema.sources.notebookId, id)),
    db.delete(schema.checkpoints).where(eq(schema.checkpoints.notebookId, id)),
    db.delete(schema.modules).where(eq(schema.modules.notebookId, id)),
    db.delete(schema.messages).where(eq(schema.messages.notebookId, id)),
    db.delete(schema.checks).where(eq(schema.checks.notebookId, id)),
    db.delete(schema.boards).where(eq(schema.boards.notebookId, id)),
    db.delete(schema.notes).where(eq(schema.notes.notebookId, id)),
    db.delete(schema.flashcards).where(eq(schema.flashcards.notebookId, id)),
    db.delete(schema.quizAttempts).where(eq(schema.quizAttempts.notebookId, id)),
    db.delete(schema.quizzes).where(eq(schema.quizzes.notebookId, id)),
    db.delete(schema.notebooks).where(eq(schema.notebooks.id, id)),
  ]);

  return NextResponse.json({ ok: true });
}
