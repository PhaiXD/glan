import { NextResponse } from "next/server";
import { z } from "zod";
import { extractGeminiContext, generateJson, runWithGeminiContext } from "@/lib/gemini/client";
import { newId } from "@/lib/id";

export const maxDuration = 60;

const bodySchema = z.object({
  language: z.enum(["en", "th"]).default("en"),
  sections: z
    .array(
      z.object({
        id: z.string(),
        sourceName: z.string(),
        title: z.string(),
        content: z.string(),
      }),
    )
    .min(1),
});

const PRETEST_SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      description: "4 to 6 diagnostic multiple-choice questions spanning basic to advanced concepts in the sources.",
      items: {
        type: "object",
        properties: {
          topic: { type: "string", description: "Short concept name tested by this question (2-6 words)." },
          difficulty: { type: "string", enum: ["basic", "intermediate", "advanced"] },
          question: { type: "string", description: "Clear diagnostic question (supports $LaTeX$)." },
          options: {
            type: "array",
            items: { type: "string" },
            description: "Exactly 4 concise, plausible multiple-choice options.",
          },
          correctAnswer: {
            type: "string",
            description: "Must match one of the 4 options verbatim.",
          },
        },
        required: ["topic", "difficulty", "question", "options", "correctAnswer"],
      },
    },
  },
  required: ["questions"],
};

export interface PretestQuestion {
  id: string;
  topic: string;
  difficulty: "basic" | "intermediate" | "advanced";
  question: string;
  options: string[];
  correctAnswer: string;
}

export async function POST(req: Request) {
  const ctx = extractGeminiContext(req);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Add at least one ready source first." }, { status: 400 });
  }

  const { language, sections } = parsed.data;

  try {
    return await runWithGeminiContext(ctx, async () => {
      const packed = sections
        .map((s) => `### (${s.sourceName}) ${s.title}\n${s.content.slice(0, 3500)}`)
        .join("\n\n")
        .slice(0, 28_000);

      const langRule =
        language === "th"
          ? "Write all topics, questions, and options in natural Thai (keep standard English technical terms in parentheses when helpful)."
          : "Write all topics, questions, and options in clear, concise English.";

      const systemInstruction = `You design short diagnostic pre-tests for an adaptive AI tutor.
Goal: Quickly gauge how much the learner already understands about the uploaded study material BEFORE generating their learning roadmap.

Rules:
- Generate 5 diagnostic multiple-choice questions (or 4 if the source is very short).
- Cover a progression of distinct concepts: ~2 basic (foundational definitions/ideas), ~2 intermediate (core rules/application), ~1 advanced (synthesis/edge case).
- Every question must test genuine understanding, not obscure trivia.
- Use $...$ for LaTeX math.
- Each question MUST have 4 distinct options, and \`correctAnswer\` MUST match one of the 4 options verbatim.
- ${langRule}`;

      const { data } = await generateJson<{
        questions: Omit<PretestQuestion, "id">[];
      }>({
        tier: "fast",
        thinking: "low",
        contents: [
          {
            role: "user",
            parts: [{ text: `Create a diagnostic pre-test for these study sources:\n\n${packed}` }],
          },
        ],
        schema: PRETEST_SCHEMA,
        config: { systemInstruction },
      });

      const questions: PretestQuestion[] = (data.questions || [])
        .filter((q) => q.question && Array.isArray(q.options) && q.options.length >= 2 && q.correctAnswer)
        .slice(0, 6)
        .map((q) => ({
          id: newId(),
          topic: (q.topic || "Core concept").trim(),
          difficulty:
            q.difficulty === "basic" || q.difficulty === "intermediate" || q.difficulty === "advanced"
              ? q.difficulty
              : "basic",
          question: q.question.trim(),
          options: q.options.map((o) => String(o).trim()),
          correctAnswer: q.correctAnswer.trim(),
        }));

      if (questions.length === 0) {
        return NextResponse.json({ error: "Could not create pre-test questions." }, { status: 500 });
      }

      return NextResponse.json({ questions });
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "Could not create pre-test right now." },
      { status: 503 },
    );
  }
}
