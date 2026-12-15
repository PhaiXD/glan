import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/id";
import { generateSyllabus } from "@/lib/gemini/syllabus";
import type { TutorLanguage } from "@/lib/types";

export const maxDuration = 120;

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: notebookId } = await ctx.params;
  const db = await getDb();

  const [nb] = await db.select().from(schema.notebooks).where(eq(schema.notebooks.id, notebookId));
  if (!nb) return NextResponse.json({ error: "Notebook not found" }, { status: 404 });

  const sources = await db
    .select()
    .from(schema.sources)
    .where(eq(schema.sources.notebookId, notebookId))
    .orderBy(asc(schema.sources.createdAt));

  const readySources = sources.filter((s) => s.status === "ready");
  if (readySources.length === 0) {
    return NextResponse.json({ error: "Add at least one ready source first." }, { status: 400 });
  }

  const srcNameMap = new Map(readySources.map((s) => [s.id, s.name]));
  const rawSections = await db
    .select()
    .from(schema.sourceSections)
    .where(eq(schema.sourceSections.notebookId, notebookId))
    .orderBy(asc(schema.sourceSections.idx));

  const sections = rawSections
    .filter((s) => srcNameMap.has(s.sourceId))
    .map((s) => ({
      id: s.id,
      sourceName: srcNameMap.get(s.sourceId)!,
      title: s.title,
      content: s.content,
    }));

  if (sections.length === 0) {
    return NextResponse.json({ error: "No extracted sections found." }, { status: 400 });
  }

  await db
    .update(schema.notebooks)
    .set({ syllabusStatus: "generating", syllabusError: null, updatedAt: Date.now() })
    .where(eq(schema.notebooks.id, notebookId));

  try {
    const language: TutorLanguage = nb.language === "th" ? "th" : "en";
    const { syllabus } = await generateSyllabus({ language, sections });

    // Replace previous roadmap cleanly
    await db.delete(schema.checks).where(eq(schema.checks.notebookId, notebookId));
    await db.delete(schema.checkpoints).where(eq(schema.checkpoints.notebookId, notebookId));
    await db.delete(schema.modules).where(eq(schema.modules.notebookId, notebookId));

    const modValues: (typeof schema.modules.$inferInsert)[] = [];
    const cpValues: (typeof schema.checkpoints.$inferInsert)[] = [];
    let globalIdx = 0;

    for (let mi = 0; mi < syllabus.modules.length; mi++) {
      const m = syllabus.modules[mi];
      const modId = newId();
      modValues.push({
        id: modId,
        notebookId,
        idx: mi,
        title: m.title,
        summary: m.summary,
      });

      for (const cp of m.checkpoints) {
        cpValues.push({
          id: newId(),
          notebookId,
          moduleId: modId,
          idx: globalIdx++,
          title: cp.title,
          objective: cp.objective,
          keyPoints: cp.keyPoints,
          sectionIds: cp.sectionIds,
          masteryCriteria: cp.masteryCriteria,
          status: "pending",
          attempts: 0,
          masteredAt: null,
        });
      }
    }

    if (modValues.length) await db.insert(schema.modules).values(modValues);
    if (cpValues.length) await db.insert(schema.checkpoints).values(cpValues);

    const firstCpId = cpValues[0]?.id ?? null;
    const isDefaultTitle = nb.title === "Untitled notebook" || nb.title === "สมุดไม่มีชื่อ";
    const nextTitle = isDefaultTitle && syllabus.suggestedTitle ? syllabus.suggestedTitle : nb.title;

    await db
      .update(schema.notebooks)
      .set({
        title: nextTitle,
        syllabusStatus: "ready",
        syllabusError: null,
        activeCheckpointId: firstCpId,
        updatedAt: Date.now(),
      })
      .where(eq(schema.notebooks.id, notebookId));

    return NextResponse.json({
      ok: true,
      title: nextTitle,
      moduleCount: modValues.length,
      checkpointCount: cpValues.length,
      activeCheckpointId: firstCpId,
    });
  } catch (err) {
    const msg = (err as Error)?.message || "Failed to generate roadmap";
    await db
      .update(schema.notebooks)
      .set({ syllabusStatus: "error", syllabusError: msg.slice(0, 400), updatedAt: Date.now() })
      .where(eq(schema.notebooks.id, notebookId));
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
