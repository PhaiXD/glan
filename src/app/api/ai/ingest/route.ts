import { NextResponse } from "next/server";
import { extractGeminiContext, runWithGeminiContext } from "@/lib/gemini/client";
import { ingestBinarySource, ingestTextSource } from "@/lib/gemini/ingest";

export const maxDuration = 120;

export async function POST(req: Request) {
  const ctx = extractGeminiContext(req);
  try {
    return await runWithGeminiContext(ctx, async () => {
      const ct = req.headers.get("content-type") || "";
      if (ct.includes("multipart/form-data")) {
        const form = await req.formData();
        const file = form.get("file");
        if (!(file instanceof File)) {
          return NextResponse.json({ error: "Missing file" }, { status: 400 });
        }
        const buffer = Buffer.from(await file.arrayBuffer());
        const mime =
          file.type ||
          (file.name.endsWith(".md")
            ? "text/markdown"
            : file.name.endsWith(".pdf")
              ? "application/pdf"
              : "application/octet-stream");
        const result = await ingestBinarySource({ name: file.name, mime, buffer });
        return NextResponse.json({
          name: file.name,
          mime,
          size: file.size,
          markdown: result.markdown,
          sections: result.sections,
        });
      }

      const body = (await req.json().catch(() => null)) as { name?: string; text?: string } | null;
      const text = (body?.text || "").trim();
      const name = (body?.name || "").trim() || "Pasted notes";
      if (!text) return NextResponse.json({ error: "Text cannot be empty" }, { status: 400 });

      const result = await ingestTextSource(name, text);
      return NextResponse.json({
        name,
        mime: "text/markdown",
        size: Buffer.byteLength(text, "utf-8"),
        markdown: result.markdown,
        sections: result.sections,
      });
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message || "Failed to read source" }, { status: 500 });
  }
}
