import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/id";
import { readStoredFile, saveUploadedFile } from "@/lib/storage";
import { ingestBinarySource, ingestTextSource } from "@/lib/gemini/ingest";

export const maxDuration = 120;

const MAX_BYTES = 25 * 1024 * 1024;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.sources)
    .where(eq(schema.sources.notebookId, id))
    .orderBy(asc(schema.sources.createdAt));
  return NextResponse.json({ sources: rows });
}

async function runIngestion(sourceId: string, notebookId: string) {
  const db = await getDb();
  const [src] = await db.select().from(schema.sources).where(eq(schema.sources.id, sourceId));
  if (!src) throw new Error("Source not found");

  try {
    let result;
    if (src.rawText !== null && src.rawText !== undefined) {
      result = await ingestTextSource(src.name, src.rawText);
    } else if (src.storageUrl) {
      const buffer = await readStoredFile(src.storageUrl);
      result = await ingestBinarySource({ name: src.name, mime: src.mime, buffer });
    } else {
      throw new Error("Source has neither text nor file");
    }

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
    await db.update(schema.notebooks).set({ updatedAt: Date.now() }).where(eq(schema.notebooks.id, notebookId));

    const [updated] = await db.select().from(schema.sources).where(eq(schema.sources.id, sourceId));
    return updated;
  } catch (err) {
    const message = (err as Error)?.message || "Failed to read source";
    await db
      .update(schema.sources)
      .set({ status: "error", error: message.slice(0, 400) })
      .where(eq(schema.sources.id, sourceId));
    const [updated] = await db.select().from(schema.sources).where(eq(schema.sources.id, sourceId));
    return updated;
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: notebookId } = await ctx.params;
  const db = await getDb();

  const [nb] = await db.select().from(schema.notebooks).where(eq(schema.notebooks.id, notebookId));
  if (!nb) return NextResponse.json({ error: "Notebook not found" }, { status: 404 });

  const contentType = req.headers.get("content-type") || "";
  const sourceId = newId();
  const now = Date.now();

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing file" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "File exceeds 25 MB limit" }, { status: 413 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const mime = file.type || (file.name.endsWith(".md") ? "text/markdown" : "application/octet-stream");
    const storageUrl = await saveUploadedFile({
      notebookId,
      sourceId,
      filename: file.name,
      mime,
      buffer,
    });

    await db.insert(schema.sources).values({
      id: sourceId,
      notebookId,
      name: file.name,
      mime,
      size: file.size,
      storageUrl,
      rawText: null,
      status: "processing",
      error: null,
      markdown: null,
      createdAt: now,
    });

    const source = await runIngestion(sourceId, notebookId);
    return NextResponse.json({ source }, { status: 201 });
  }

  // JSON: either pasted text or a client-uploaded Vercel Blob URL
  const body = (await req.json().catch(() => null)) as
    | { name?: string; text?: string; blobUrl?: string; mime?: string; size?: number }
    | null;
  if (!body) return NextResponse.json({ error: "Invalid body" }, { status: 400 });

  if (body.blobUrl && body.name) {
    await db.insert(schema.sources).values({
      id: sourceId,
      notebookId,
      name: body.name,
      mime: body.mime || "application/pdf",
      size: Number(body.size || 0),
      storageUrl: body.blobUrl,
      rawText: null,
      status: "processing",
      error: null,
      markdown: null,
      createdAt: now,
    });
    const source = await runIngestion(sourceId, notebookId);
    return NextResponse.json({ source }, { status: 201 });
  }

  const text = (body.text || "").trim();
  const name = (body.name || "").trim() || "Pasted notes";
  if (!text) return NextResponse.json({ error: "Text cannot be empty" }, { status: 400 });

  await db.insert(schema.sources).values({
    id: sourceId,
    notebookId,
    name,
    mime: "text/markdown",
    size: Buffer.byteLength(text, "utf-8"),
    storageUrl: null,
    rawText: text,
    status: "processing",
    error: null,
    markdown: null,
    createdAt: now,
  });

  const source = await runIngestion(sourceId, notebookId);
  return NextResponse.json({ source }, { status: 201 });
}
