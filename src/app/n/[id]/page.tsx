import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { NotebookWorkspace } from "@/components/workspace/NotebookWorkspace";
import type { NotebookWorkspaceData, PublicCheck, PublicCheckpoint } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function NotebookPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const db = await getDb();

  const [nb] = await db.select().from(schema.notebooks).where(eq(schema.notebooks.id, id));
  if (!nb) notFound();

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

  const initial: NotebookWorkspaceData = {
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

  return <NotebookWorkspace initial={initial} />;
}
