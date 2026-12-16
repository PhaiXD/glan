import { NextResponse } from "next/server";
import { z } from "zod";
import { extractGeminiContext, generateJson, runWithGeminiContext } from "@/lib/gemini/client";
import { newId } from "@/lib/id";

export const maxDuration = 60;

const bodySchema = z.object({
  language: z.enum(["en", "th"]).default("en"),
  scope: z.enum(["checkpoint", "module", "all"]).default("all"),
  count: z.number().int().min(3).max(12).default(5),
  checkpoints: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        objective: z.string(),
        keyPoints: z.array(z.string()).default([]),
        status: z.string(),
      }),
    )
    .default([]),
  sections: z
    .array(
      z.object({
        title: z.string(),
        content: z.string(),
      }),
    )
    .default([]),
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
          question: { type: "string" },
          options: { type: "array", items: { type: "string" } },
          correctAnswer: { type: "string" },
          explanation: { type: "string" },
          checkpointId: { type: "string" },
        },
        required: ["type", "question", "correctAnswer", "explanation"],
      },
    },
  },
  required: ["title", "questions"],
};

export async function POST(req: Request) {
  const ctx = extractGeminiContext(req);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid quiz request" }, { status: 400 });

  const { language, scope, count, checkpoints, sections } = parsed.data;
  if (checkpoints.length === 0 && sections.length === 0) {
    return NextResponse.json({ error: "Add sources first to generate a quiz." }, { status: 400 });
  }

  try {
    return await runWithGeminiContext(ctx, async () => {
      const cpBlock = checkpoints
        .map(
          (c) =>
            `[CP: ${c.id}] (${c.status === "skipped" ? "SKIPPED - INCLUDE EXTRA QUESTIONS" : c.status}) ${c.title}: ${c.objective} | Key points: ${c.keyPoints.join("; ")}`,
        )
        .join("\n");

      const srcBlock = sections
        .map((s) => `### ${s.title}\n${s.content.slice(0, 3000)}`)
        .join("\n\n")
        .slice(0, 24_000);

      const systemInstruction = `You write engaging, conceptually strong quizzes for active recall.
- Write in ${language === "th" ? "natural Thai (keep standard English technical terms in parentheses when helpful)" : "clear English"}.
- Mix ~70% multiple-choice (4 plausible options) and ~30% concise short-answer questions.
- Wrap EVERY math expression, function, exponent, or symbol (like $f(x) = x^3$, $e^x$, $\\sin x$, $A \\cup B$) in $...$ with proper JSON-escaped backslashes (e.g. \\\\cup, \\\\frac, \\\\vec).
- Give extra weight to any checkpoint marked SKIPPED.
- Ensure every mcq correctAnswer matches one of the 4 options EXACTLY.`;

      const { data } = await generateJson<{
        title: string;
        questions: {
          type: "mcq" | "short";
          question: string;
          options?: string[];
          correctAnswer: string;
          explanation: string;
          checkpointId?: string;
        }[];
      }>({
        tier: "fast",
        thinking: "low",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Create a ${count}-question quiz (scope: ${scope}).\n\nCheckpoints:\n${cpBlock || "(none)"}\n\nSource material:\n${srcBlock}`,
              },
            ],
          },
        ],
        schema: QUIZ_SCHEMA,
        config: { systemInstruction },
      });

      const validCpIds = new Set(checkpoints.map((c) => c.id));
      const questions = (data.questions || [])
        .filter((q) => q.question && q.correctAnswer)
        .slice(0, 12)
        .map((q) => ({
          id: newId(),
          type: q.type === "short" ? ("short" as const) : ("mcq" as const),
          question: q.question.trim(),
          options: q.type === "mcq" && Array.isArray(q.options) && q.options.length >= 2 ? q.options.map(String) : undefined,
          correctAnswer: q.correctAnswer.trim(),
          explanation: (q.explanation || "").trim(),
          checkpointId: q.checkpointId && validCpIds.has(q.checkpointId) ? q.checkpointId : null,
        }));

      if (questions.length === 0) {
        return NextResponse.json({ error: "Could not generate quiz questions." }, { status: 500 });
      }

      return NextResponse.json({
        quiz: {
          id: newId(),
          scope,
          title: (data.title || "Practice Quiz").trim(),
          questions,
          createdAt: Date.now(),
        },
      });
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message || "Could not generate quiz." }, { status: 503 });
  }
}
