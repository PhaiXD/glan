import { NextResponse } from "next/server";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/id";
import { generateJson } from "@/lib/gemini/client";
import type { TutorLanguage } from "@/lib/types";

export interface QuizQuestion {
  id: string;
  type: "mcq" | "short";
  question: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  checkpointId?: string | null;
}

const createSchema = z.object({
  scope: z.enum(["checkpoint", "module", "all"]).default("all"),
  count: z.number().int().min(3).max(12).default(5),
});

const QUIZ_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["mcq", "short"] },
          question: { type: "string", description: "Clear question (supports $LaTeX$)." },
          options: {
            type: "array",
            items: { type: "string" },
            description: "Exactly 4 choices for mcq; omit or empty for short.",
          },
          correctAnswer: {
            type: "string",
            description: "For mcq, must match one of the options verbatim. For short, concise canonical answer.",
          },
          explanation: { type: "string", description: "Clear 1-3 sentence explanation shown after answering." },
          checkpointId: { type: "string" },
        },
        required: ["type", "question", "correctAnswer", "explanation"],
      },
    },
  },
  required: ["title", "questions"],
};

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: notebookId } = await ctx.params;
  const db = await getDb();
  const [quizRows, attemptRows] = await Promise.all([
    db.select().from(schema.quizzes).where(eq(schema.quizzes.notebookId, notebookId)).orderBy(desc(schema.quizzes.createdAt)),
    db.select().from(schema.quizAttempts).where(eq(schema.quizAttempts.notebookId, notebookId)).orderBy(desc(schema.quizAttempts.createdAt)),
  ]);
  return NextResponse.json({ quizzes: quizRows, attempts: attemptRows });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: notebookId } = await ctx.params;
  const parsed = createSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid quiz config" }, { status: 400 });

  const db = await getDb();
  const [nb] = await db.select().from(schema.notebooks).where(eq(schema.notebooks.id, notebookId));
  if (!nb) return NextResponse.json({ error: "Notebook not found" }, { status: 404 });
  const lang: TutorLanguage = nb.language === "th" ? "th" : "en";

  const [cps, sections] = await Promise.all([
    db.select().from(schema.checkpoints).where(eq(schema.checkpoints.notebookId, notebookId)).orderBy(asc(schema.checkpoints.idx)),
    db.select().from(schema.sourceSections).where(eq(schema.sourceSections.notebookId, notebookId)).orderBy(asc(schema.sourceSections.idx)),
  ]);

  if (cps.length === 0 && sections.length === 0) {
    return NextResponse.json({ error: "Add sources first to create a quiz." }, { status: 400 });
  }

  const activeCp = cps.find((c) => c.id === nb.activeCheckpointId) ?? cps[0] ?? null;
  let scopedCps = cps;
  if (parsed.data.scope === "checkpoint" && activeCp) {
    scopedCps = [activeCp];
  } else if (parsed.data.scope === "module" && activeCp) {
    scopedCps = cps.filter((c) => c.moduleId === activeCp.moduleId);
  }

  const sectionIdSet = new Set(scopedCps.flatMap((c) => c.sectionIds || []));
  const relevantSections = sectionIdSet.size > 0 ? sections.filter((s) => sectionIdSet.has(s.id)) : sections;

  const cpBlock = scopedCps
    .map(
      (c) =>
        `[CP: ${c.id}] (${c.status === "skipped" ? "SKIPPED - INCLUDE EXTRA QUESTIONS" : c.status}) ${c.title}: ${c.objective} | Key points: ${(c.keyPoints || []).join("; ")}`,
    )
    .join("\n");

  const srcBlock = relevantSections
    .map((s) => `### ${s.title}\n${s.content.slice(0, 3000)}`)
    .join("\n\n")
    .slice(0, 24_000);

  const systemInstruction = `You write engaging, conceptually strong quizzes for active recall.
- Write in ${lang === "th" ? "natural Thai (keep standard English technical terms in parentheses when helpful)" : "clear English"}.
- Mix ~70% multiple-choice (4 plausible options) and ~30% concise short-answer questions.
- Use $...$ for LaTeX math.
- Give extra weight to any checkpoint marked SKIPPED.
- Ensure every mcq correctAnswer matches one of the 4 options EXACTLY.`;

  try {
    const { data } = await generateJson<{
      title: string;
      questions: Omit<QuizQuestion, "id">[];
    }>({
      tier: "fast",
      thinking: "low",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Create a ${parsed.data.count}-question quiz (scope: ${parsed.data.scope}).\n\nCheckpoints:\n${cpBlock || "(none)"}\n\nSource material:\n${srcBlock}`,
            },
          ],
        },
      ],
      schema: QUIZ_SCHEMA,
      config: { systemInstruction },
    });

    const validCpIds = new Set(cps.map((c) => c.id));
    const questions: QuizQuestion[] = (data.questions || [])
      .filter((q) => q.question && q.correctAnswer)
      .slice(0, 12)
      .map((q) => ({
        id: newId(),
        type: q.type === "short" ? "short" : "mcq",
        question: q.question.trim(),
        options: q.type === "mcq" && Array.isArray(q.options) && q.options.length >= 2 ? q.options.map(String) : undefined,
        correctAnswer: q.correctAnswer.trim(),
        explanation: (q.explanation || "").trim(),
        checkpointId: q.checkpointId && validCpIds.has(q.checkpointId) ? q.checkpointId : null,
      }));

    if (questions.length === 0) {
      return NextResponse.json({ error: "Could not generate quiz questions." }, { status: 500 });
    }

    const quiz = {
      id: newId(),
      notebookId,
      scope: parsed.data.scope,
      title: (data.title || "Practice Quiz").trim(),
      questions,
      createdAt: Date.now(),
    };

    await db.insert(schema.quizzes).values(quiz);
    return NextResponse.json({ quiz }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "Could not generate quiz right now." },
      { status: 503 },
    );
  }
}
