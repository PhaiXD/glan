import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";

const bodySchema = z.object({
  content: z.string().max(200_000),
});

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: notebookId } = await ctx.params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid note" }, { status: 400 });

  const db = await getDb();
  const now = Date.now();
  await db
    .insert(schema.notes)
    .values({ notebookId, content: parsed.data.content, updatedAt: now })
    .onConflictDoUpdate({
      target: schema.notes.notebookId,
      set: { content: parsed.data.content, updatedAt: now },
    });

  return NextResponse.json({ ok: true, updatedAt: now });
}
