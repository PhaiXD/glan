import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string; boardKey: string }> },
) {
  const { id: notebookId, boardKey } = await ctx.params;
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.boards)
    .where(and(eq(schema.boards.notebookId, notebookId), eq(schema.boards.boardKey, boardKey)));

  return NextResponse.json({ scene: row?.scene ?? null, updatedAt: row?.updatedAt ?? null });
}

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string; boardKey: string }> },
) {
  const { id: notebookId, boardKey } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { scene?: Record<string, unknown> } | null;
  if (!body || !body.scene || typeof body.scene !== "object") {
    return NextResponse.json({ error: "Invalid board scene" }, { status: 400 });
  }

  const db = await getDb();
  const now = Date.now();
  await db
    .insert(schema.boards)
    .values({
      notebookId,
      boardKey,
      scene: body.scene,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [schema.boards.notebookId, schema.boards.boardKey],
      set: { scene: body.scene, updatedAt: now },
    });

  return NextResponse.json({ ok: true, updatedAt: now });
}
