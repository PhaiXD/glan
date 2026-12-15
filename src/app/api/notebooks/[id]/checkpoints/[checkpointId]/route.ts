import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/id";
import { applyConfirmedSkip, getVisualState, type StoredCheckpointStatus } from "@/lib/tutor/state";

const actionSchema = z.object({
  action: z.enum(["select", "skip"]),
});

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string; checkpointId: string }> },
) {
  const { id: notebookId, checkpointId } = await ctx.params;
  const parsed = actionSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid action" }, { status: 400 });

  const db = await getDb();
  const cpRows = await db
    .select()
    .from(schema.checkpoints)
    .where(eq(schema.checkpoints.notebookId, notebookId))
    .orderBy(asc(schema.checkpoints.idx));

  const target = cpRows.find((c) => c.id === checkpointId);
  if (!target) return NextResponse.json({ error: "Checkpoint not found" }, { status: 404 });

  const minimal = cpRows.map((c) => ({
    id: c.id,
    idx: c.idx,
    status: c.status as StoredCheckpointStatus,
  }));

  if (parsed.data.action === "select") {
    const visual = getVisualState(
      { id: target.id, idx: target.idx, status: target.status as StoredCheckpointStatus },
      minimal,
    );
    // Locked checkpoints cannot simply be selected without testing out!
    if (visual === "locked") {
      return NextResponse.json(
        { error: "This step is locked. Use Test Out to prove mastery first." },
        { status: 403 },
      );
    }

    await db
      .update(schema.notebooks)
      .set({ activeCheckpointId: checkpointId, updatedAt: Date.now() })
      .where(eq(schema.notebooks.id, notebookId));

    return NextResponse.json({ ok: true, activeCheckpointId: checkpointId });
  }

  // Confirmed skip (user already confirmed the warning dialog)
  const outcome = applyConfirmedSkip({ checkpointId, checkpoints: minimal });

  await db
    .update(schema.checkpoints)
    .set({ status: outcome.newStatus })
    .where(eq(schema.checkpoints.id, checkpointId));

  // Close any open check on this checkpoint
  await db
    .update(schema.checks)
    .set({ status: "closed" })
    .where(
      and(
        eq(schema.checks.notebookId, notebookId),
        eq(schema.checks.checkpointId, checkpointId),
        eq(schema.checks.status, "open"),
      ),
    );

  await db
    .update(schema.notebooks)
    .set({ activeCheckpointId: outcome.nextActiveCheckpointId, updatedAt: Date.now() })
    .where(eq(schema.notebooks.id, notebookId));

  await db.insert(schema.messages).values({
    id: newId(),
    notebookId,
    checkpointId,
    role: "system",
    kind: "event",
    content: `Skipped "${target.title}" (marked unverified — you can return anytime).`,
    meta: { event: "skipped", checkpointId, title: target.title },
    createdAt: Date.now(),
  });

  return NextResponse.json({
    ok: true,
    status: outcome.newStatus,
    nextActiveCheckpointId: outcome.nextActiveCheckpointId,
    roadmapComplete: outcome.roadmapComplete,
  });
}
