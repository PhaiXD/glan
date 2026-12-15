import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/id";
import { deleteStoredFile, readStoredFile } from "@/lib/storage";
import { ingestBinarySource, ingestTextSource } from "@/lib/gemini/ingest";

export const maxDuration = 120;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string; sourceId: string }> }) {
  const { id: notebookId, sourceId } = await ctx.params;
  const db = await getDb();
  const [source] = await db
    .select()
    .from(schema.sources)
    .where(and(eq(schema.sources.id, sourceId), eq(schema.sources.notebookId, notebookId)));
  if (!source) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const sections = await db
    .select()
    .from(schema.sourceSections)
    .where(eq(schema.sourceSections.sourceId, sourceId))
    .orderBy(asc(schema.sourceSections.idx));

  return NextResponse.json({ source, sections });
}

/** Retry failed ingestion. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string; sourceId: string }> }) {
  const { id: notebookId, sourceId } = await ctx.params;
  const db = await getDb();
  const [src] = await db
    .select()
    .from(schema.sources)
    .where(and(eq(schema.sources.id, sourceId), eq(schema.sources.notebookId, notebookId)));
  if (!src) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await db
    .update(schema.sources)
    .set({ status: "processing", error: null })
    .where(eq(schema.sources.id, sourceId));

  try {
    const result =
      src.rawText !== null && src.rawText !== undefined
        ? await ingestTextSource(src.name, src.rawText)
        : await ingestBinarySource({
            name: src.name,
            mime: src.mime,
            buffer: await readStoredFile(src.storageUrl!),
          });

    await db.delete(schema.sourceSections).where(eq(schema.sourceSections.sourceId, sourceId));
    if (result.sections.length > 0) {
      await db.insert(schema.sourceSections).values(
        result.sections.map((sec, idx) => ({
          id: newId(),
          sourceId,
          notebookId,
          idx,
          title: sec.title,
          content: sec.content,
        })),
      );
    }

    await db
      .update(schema.sources)
      .set({ status: "ready", markdown: result.markdown, error: null })
      .where(eq(schema.sources.id, sourceId));
  } catch (err) {
    await db
      .update(schema.sources)
      .set({ status: "error", error: ((err as Error)?.message || "Retry failed").slice(0, 400) })
      .where(eq(schema.sources.id, sourceId));
  }

  const [updated] = await db.select().from(schema.sources).where(eq(schema.sources.id, sourceId));
  return NextResponse.json({ source: updated });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string; sourceId: string }> }) {
  const { id: notebookId, sourceId } = await ctx.params;
  const db = await getDb();
  const [src] = await db
    .select()
    .from(schema.sources)
    .where(and(eq(schema.sources.id, sourceId), eq(schema.sources.notebookId, notebookId)));
  if (!src) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await deleteStoredFile(src.storageUrl);
  await db.delete(schema.sourceSections).where(eq(schema.sourceSections.sourceId, sourceId));
  await db.delete(schema.sources).where(eq(schema.sources.id, sourceId));

  return NextResponse.json({ ok: true });
}
