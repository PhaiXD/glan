import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { reviewFsrsCard } from "@/lib/fsrs";

const patchSchema = z.object({
  rating: z.enum(["again", "hard", "good", "easy"]),
});

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string; cardId: string }> },
) {
  const { id: notebookId, cardId } = await ctx.params;
  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid rating" }, { status: 400 });

  const db = await getDb();
  const [card] = await db
    .select()
    .from(schema.flashcards)
    .where(and(eq(schema.flashcards.id, cardId), eq(schema.flashcards.notebookId, notebookId)));
  if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 });

  const { state, due } = reviewFsrsCard(card.fsrs, parsed.data.rating, new Date());
  await db
    .update(schema.flashcards)
    .set({ fsrs: state, due })
    .where(eq(schema.flashcards.id, cardId));

  return NextResponse.json({ ok: true, due, fsrs: state, now: Date.now() });
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string; cardId: string }> },
) {
  const { id: notebookId, cardId } = await ctx.params;
  const db = await getDb();
  await db
    .delete(schema.flashcards)
    .where(and(eq(schema.flashcards.id, cardId), eq(schema.flashcards.notebookId, notebookId)));
  return NextResponse.json({ ok: true });
}
