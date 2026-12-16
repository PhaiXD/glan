import { NextResponse } from "next/server";
import { z } from "zod";
import { extractGeminiContext, generateJson, runWithGeminiContext } from "@/lib/gemini/client";
import { newId } from "@/lib/id";

export const maxDuration = 60;

const bodySchema = z.object({
  language: z.enum(["en", "th"]).default("en"),
  notebookTitle: z.string().default("Study Topic"),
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
    .min(1),
  sections: z.array(z.object({ title: z.string(), content: z.string() })).default([]),
});

const FINAL_TEST_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    questions: {
      type: "array",
      description: "Comprehensive final mastery test questions spanning all checkpoints.",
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
        required: ["type", "question", "correctAnswer", "explanation", "checkpointId"],
      },
    },
  },
  required: ["title", "questions"],
};

export async function POST(req: Request) {
  const ctx = extractGeminiContext(req);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Build a learning roadmap first." }, { status: 400 });
  }

  const { language, notebookTitle, checkpoints, sections } = parsed.data;
  const targetCount = Math.min(10, Math.max(5, checkpoints.length));

  try {
    return await runWithGeminiContext(ctx, async () => {
      const cpBlock = checkpoints
        .map(
          (c, i) =>
            `${i + 1}. [CP: ${c.id}] (${c.status === "skipped" ? "SKIPPED - MUST TEST" : c.status}) ${c.title}\n   Objective: ${c.objective}\n   Key points: ${c.keyPoints.join("; ")}`,
        )
        .join("\n");

      const srcBlock = sections
        .map((s) => `### ${s.title}\n${s.content.slice(0, 2600)}`)
        .join("\n\n")
        .slice(0, 24_000);

      const systemInstruction = `You design rigorous, fair Final Mastery Exams for a Socratic learning app.
Goal: Verify whether the student truly understands the ENTIRE roadmap for "${notebookTitle}".

Rules:
- Write in ${language === "th" ? "natural Thai (keep standard English technical terms in parentheses when helpful)" : "clear, concise English"}.
- Generate ${targetCount} questions covering ALL modules and checkpoints across the roadmap (and MUST test every checkpoint marked SKIPPED - MUST TEST).
- Mix ~70% conceptual/application multiple-choice (4 distinct plausible options) and ~30% concise short-answer synthesis questions.
- Wrap EVERY math formula, function, exponent, or symbol (like $f(x) = x^2$, $\\vec{a}$, $A \\cap B$) in $...$ with proper JSON-escaped backslashes (e.g. \\\\cap, \\\\frac, \\\\vec).
- For every mcq question, \`correctAnswer\` MUST match one of the 4 \`options\` verbatim.
- Tag every question with the exact \`checkpointId\` from the [CP: ...] list.`;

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
        tier: "deep",
        thinking: "medium",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Create a ${targetCount}-question Final Mastery Test covering these checkpoints:\n\n${cpBlock}\n\nReference study material:\n${srcBlock}`,
              },
            ],
          },
        ],
        schema: FINAL_TEST_SCHEMA,
        config: { systemInstruction },
      });

      const validCpIds = new Set(checkpoints.map((c) => c.id));
      const fallbackCpId = checkpoints[0]?.id ?? null;
      const questions = (data.questions || [])
        .filter((q) => q.question && q.correctAnswer)
        .slice(0, 12)
        .map((q) => ({
          id: newId(),
          type: q.type === "short" ? ("short" as const) : ("mcq" as const),
          question: q.question.trim(),
          options:
            q.type === "mcq" && Array.isArray(q.options) && q.options.length >= 2
              ? q.options.map((o) => String(o).trim())
              : undefined,
          correctAnswer: q.correctAnswer.trim(),
          explanation: (q.explanation || "").trim(),
          checkpointId: q.checkpointId && validCpIds.has(q.checkpointId) ? q.checkpointId : fallbackCpId,
        }));

      if (questions.length === 0) {
        return NextResponse.json({ error: "Could not generate final test questions." }, { status: 500 });
      }

      return NextResponse.json({
        title: (data.title || (language === "th" ? "แบบทดสอบวัดความรู้ท้ายแผน" : "Final Mastery Test")).trim(),
        questions,
        generatedAt: Date.now(),
      });
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "Could not generate final test right now." },
      { status: 503 },
    );
  }
}
