import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/id";
import { createInitialFsrsState } from "@/lib/fsrs";
import { generateJson } from "@/lib/gemini/client";
import type { TutorLanguage } from "@/lib/types";

const createSchema = z.union([
  z.object({
    action: z.literal("generate"),
    count: z.number().int().min(3).max(15).optional(),
  }),
  z.object({
    front: z.string().trim().min(1).max(2000),
    back: z.string().trim().min(1).max(4000),
    checkpointId: z.string().nullable().optional(),
  }),
]);

const CARDS_SCHEMA = {
  type: "object",
  properties: {
    cards: {
      type: "array",
      items: {
        type: "object",
        properties: {
          front: { type: "string", description: "Focused active-recall prompt or question (supports $LaTeX$)." },
          back: { type: "string", description: "Concise, clear answer or formula (supports $LaTeX$)." },
          checkpointId: { type: "string", description: "Optional checkpoint ID if derived from a checkpoint." },
        },
        required: ["front", "back"],
      },
    },
  },
  required: ["cards"],
};

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: notebookId } = await ctx.params;
  const db = await getDb();
  const cards = await db
    .select()
    .from(schema.flashcards)
    .where(eq(schema.flashcards.notebookId, notebookId))
    .orderBy(asc(schema.flashcards.due));

  const now = Date.now();
  const dueCount = cards.filter((c) => c.due <= now).length;
  return NextResponse.json({ cards, dueCount, now });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: notebookId } = await ctx.params;
  const parsed = createSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const db = await getDb();
  const now = new Date();
  const nowMs = now.getTime();

  // Manual flashcard creation
  if (!("action" in parsed.data)) {
    const card = {
      id: newId(),
      notebookId,
      checkpointId: parsed.data.checkpointId ?? null,
      front: parsed.data.front,
      back: parsed.data.back,
      origin: "user",
      fsrs: createInitialFsrsState(now),
      due: nowMs,
      createdAt: nowMs,
    };
    await db.insert(schema.flashcards).values(card);
    return NextResponse.json({ card }, { status: 201 });
  }

  // AI flashcard generation
  const [nb] = await db.select().from(schema.notebooks).where(eq(schema.notebooks.id, notebookId));
  if (!nb) return NextResponse.json({ error: "Notebook not found" }, { status: 404 });
  const lang: TutorLanguage = nb.language === "th" ? "th" : "en";

  const [cps, sections, existing] = await Promise.all([
    db.select().from(schema.checkpoints).where(eq(schema.checkpoints.notebookId, notebookId)).orderBy(asc(schema.checkpoints.idx)),
    db.select().from(schema.sourceSections).where(eq(schema.sourceSections.notebookId, notebookId)).orderBy(asc(schema.sourceSections.idx)),
    db.select().from(schema.flashcards).where(eq(schema.flashcards.notebookId, notebookId)),
  ]);

  if (cps.length === 0 && sections.length === 0) {
    return NextResponse.json({ error: "Add sources first to generate flashcards." }, { status: 400 });
  }

  const count = parsed.data.count ?? 6;
  // Prioritize mastered + skipped checkpoints (extra weight on skipped!)
  const prioritized = cps.filter((c) => c.status === "skipped" || c.status === "mastered");
  const targetCps = prioritized.length > 0 ? prioritized : cps;

  const contextText =
    targetCps.length > 0
      ? targetCps
          .map(
            (c) =>
              `[CP: ${c.id}] (${c.status === "skipped" ? "SKIPPED - HIGH PRIORITY" : c.status}) ${c.title}\nObjective: ${c.objective}\nKey points: ${(c.keyPoints || []).join("; ")}`,
          )
          .join("\n\n")
      : sections
          .map((s) => `## ${s.title}\n${s.content.slice(0, 2500)}`)
          .join("\n\n")
          .slice(0, 20_000);

  const existingFronts = existing.map((c) => c.front).slice(0, 30).join("\n- ");

  const systemInstruction = `You create crisp, high-retention spaced-repetition flashcards (Anki/FSRS style).
- Write in ${lang === "th" ? "natural Thai (keep standard English technical terms in parentheses when helpful)" : "clear English"}.
- One atomic fact, formula, concept, or application per card.
- Use $...$ for LaTeX math.
- Give extra coverage to any checkpoints marked SKIPPED - HIGH PRIORITY.
- Do not duplicate existing cards.`;

  try {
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
              text: `Generate ${count} new flashcards from this material:\n\n${contextText}${existingFronts ? `\n\nAvoid duplicating these existing fronts:\n- ${existingFronts}` : ""}`,
            },
          ],
        },
      ],
      schema: CARDS_SCHEMA,
      config: { systemInstruction },
    });

    const validCpIds = new Set(cps.map((c) => c.id));
    const inserted = (data.cards || [])
      .filter((c) => c.front?.trim() && c.back?.trim())
      .slice(0, 15)
      .map((c) => ({
        id: newId(),
        notebookId,
        checkpointId: c.checkpointId && validCpIds.has(c.checkpointId) ? c.checkpointId : null,
        front: c.front.trim(),
        back: c.back.trim(),
        origin: "ai",
        fsrs: createInitialFsrsState(now),
        due: nowMs,
        createdAt: nowMs,
      }));

    if (inserted.length > 0) {
      await db.insert(schema.flashcards).values(inserted);
    }

    return NextResponse.json({ cards: inserted }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "Could not generate flashcards right now." },
      { status: 503 },
    );
  }
}
