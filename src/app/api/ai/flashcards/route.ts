import { NextResponse } from "next/server";
import { z } from "zod";
import { extractGeminiContext, generateJson, runWithGeminiContext } from "@/lib/gemini/client";
import { newId } from "@/lib/id";
import { createInitialFsrsState } from "@/lib/fsrs";

export const maxDuration = 60;

const bodySchema = z.object({
  language: z.enum(["en", "th"]).default("en"),
  count: z.number().int().min(3).max(15).default(6),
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
  sections: z.array(z.object({ title: z.string(), content: z.string() })).default([]),
  existingFronts: z.array(z.string()).default([]),
});

const CARDS_SCHEMA = {
  type: "object",
  properties: {
    cards: {
      type: "array",
      items: {
        type: "object",
        properties: {
          front: { type: "string" },
          back: { type: "string" },
          checkpointId: { type: "string" },
        },
        required: ["front", "back"],
      },
    },
  },
  required: ["cards"],
};

export async function POST(req: Request) {
  const ctx = extractGeminiContext(req);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const { language, count, checkpoints, sections, existingFronts } = parsed.data;
  if (checkpoints.length === 0 && sections.length === 0) {
    return NextResponse.json({ error: "Add sources first to generate flashcards." }, { status: 400 });
  }

  try {
    return await runWithGeminiContext(ctx, async () => {
      const prioritized = checkpoints.filter((c) => c.status === "skipped" || c.status === "mastered");
      const targetCps = prioritized.length > 0 ? prioritized : checkpoints;

      const contextText =
        targetCps.length > 0
          ? targetCps
              .map(
                (c) =>
                  `[CP: ${c.id}] (${c.status === "skipped" ? "SKIPPED - HIGH PRIORITY" : c.status}) ${c.title}\nObjective: ${c.objective}\nKey points: ${c.keyPoints.join("; ")}`,
              )
              .join("\n\n")
          : sections
              .map((s) => `## ${s.title}\n${s.content.slice(0, 2500)}`)
              .join("\n\n")
              .slice(0, 20_000);

      const avoidBlock = existingFronts.slice(0, 30).join("\n- ");

      const systemInstruction = `You create crisp, high-retention spaced-repetition flashcards (Anki/FSRS style).
- Write in ${language === "th" ? "natural Thai (keep standard English technical terms in parentheses when helpful)" : "clear English"}.
- One atomic fact, formula, concept, or application per card.
- Use $...$ for LaTeX math.
- Give extra coverage to any checkpoints marked SKIPPED - HIGH PRIORITY.
- Do not duplicate existing cards.`;

      const { data } = await generateJson<{
        cards: { front: string; back: string; checkpointId?: string }[];
      }>({
        tier: "fast",
        thinking: "low",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Generate ${count} new flashcards from this material:\n\n${contextText}${avoidBlock ? `\n\nAvoid duplicating these existing fronts:\n- ${avoidBlock}` : ""}`,
              },
            ],
          },
        ],
        schema: CARDS_SCHEMA,
        config: { systemInstruction },
      });

      const validCpIds = new Set(checkpoints.map((c) => c.id));
      const now = new Date();
      const nowMs = now.getTime();
      const cards = (data.cards || [])
        .filter((c) => c.front?.trim() && c.back?.trim())
        .slice(0, 15)
        .map((c) => ({
          id: newId(),
          checkpointId: c.checkpointId && validCpIds.has(c.checkpointId) ? c.checkpointId : null,
          front: c.front.trim(),
          back: c.back.trim(),
          origin: "ai" as const,
          fsrs: createInitialFsrsState(now),
          due: nowMs,
          createdAt: nowMs,
        }));

      return NextResponse.json({ cards });
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "Could not generate flashcards." },
      { status: 503 },
    );
  }
}
