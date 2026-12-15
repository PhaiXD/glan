import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/id";
import { generateJson } from "@/lib/gemini/client";
import type { QuizQuestion } from "../../route";

const attemptSchema = z.object({
  answers: z.record(z.string(), z.string()),
});

const SHORT_GRADE_SCHEMA = {
  type: "object",
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        properties: {
          questionId: { type: "string" },
          correct: { type: "boolean" },
        },
        required: ["questionId", "correct"],
      },
    },
  },
  required: ["results"],
};

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string; quizId: string }> },
) {
  const { id: notebookId, quizId } = await ctx.params;
  const parsed = attemptSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid answers" }, { status: 400 });

  const db = await getDb();
  const [quiz] = await db
    .select()
    .from(schema.quizzes)
    .where(and(eq(schema.quizzes.id, quizId), eq(schema.quizzes.notebookId, notebookId)));
  if (!quiz) return NextResponse.json({ error: "Quiz not found" }, { status: 404 });

  const questions = (quiz.questions || []) as QuizQuestion[];
  const userAnswers = parsed.data.answers;

  const shortToGrade: { id: string; question: string; expected: string; actual: string }[] = [];
  const gradedMap = new Map<string, boolean>();

  for (const q of questions) {
    const ans = (userAnswers[q.id] || "").trim();
    if (!ans) {
      gradedMap.set(q.id, false);
      continue;
    }
    if (q.type === "mcq") {
      gradedMap.set(q.id, norm(ans) === norm(q.correctAnswer));
    } else if (norm(ans) === norm(q.correctAnswer)) {
      gradedMap.set(q.id, true);
    } else {
      shortToGrade.push({ id: q.id, question: q.question, expected: q.correctAnswer, actual: ans });
    }
  }

  // Use instant Flash-Lite to fairly grade non-exact short answers
  if (shortToGrade.length > 0) {
    try {
      const { data } = await generateJson<{ results: { questionId: string; correct: boolean }[] }>({
        tier: "instant",
        thinking: "minimal",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Grade each short answer fairly (accept equivalent phrasing, math equivalents, Thai or English):\n${JSON.stringify(shortToGrade)}`,
              },
            ],
          },
        ],
        schema: SHORT_GRADE_SCHEMA,
      });
      for (const r of data.results || []) {
        gradedMap.set(r.questionId, Boolean(r.correct));
      }
    } catch {
      for (const s of shortToGrade) gradedMap.set(s.id, false);
    }
  }

  const gradedAnswers = questions.map((q) => ({
    questionId: q.id,
    answer: userAnswers[q.id] || "",
    correct: Boolean(gradedMap.get(q.id)),
  }));

  const score = gradedAnswers.filter((a) => a.correct).length;
  const total = questions.length;
  const weakSet = new Set<string>();
  for (const q of questions) {
    if (!gradedMap.get(q.id) && q.checkpointId) weakSet.add(q.checkpointId);
  }
  const weakCheckpointIds = [...weakSet];

  const attempt = {
    id: newId(),
    quizId,
    notebookId,
    answers: gradedAnswers,
    score,
    total,
    weakCheckpointIds,
    createdAt: Date.now(),
  };

  await db.insert(schema.quizAttempts).values(attempt);

  // Inform tutor feed silently if weak areas were identified
  if (weakCheckpointIds.length > 0) {
    const cps = await db.select().from(schema.checkpoints).where(eq(schema.checkpoints.notebookId, notebookId));
    const weakNames = cps.filter((c) => weakSet.has(c.id)).map((c) => c.title);
    if (weakNames.length > 0) {
      await db.insert(schema.messages).values({
        id: newId(),
        notebookId,
        checkpointId: null,
        role: "system",
        kind: "event",
        content: `Quiz completed (${score}/${total}). Areas to review: ${weakNames.join(", ")}.`,
        meta: { event: "quiz_result", score, total, weakCheckpointIds },
        createdAt: Date.now(),
      });
    }
  }

  return NextResponse.json({ attempt });
}
