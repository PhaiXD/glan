import { NextResponse } from "next/server";
import { z } from "zod";
import { extractGeminiContext, runWithGeminiContext } from "@/lib/gemini/client";
import { generateSyllabus } from "@/lib/gemini/syllabus";
import { sealPayload, type SealedMasterySecret } from "@/lib/tutor/seal";

export const maxDuration = 120;

const bodySchema = z.object({
  language: z.enum(["en", "th"]).default("en"),
  sections: z
    .array(
      z.object({
        id: z.string(),
        sourceName: z.string(),
        title: z.string(),
        content: z.string(),
      }),
    )
    .min(1),
});

export async function POST(req: Request) {
  const ctx = extractGeminiContext(req);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Add at least one ready source first." }, { status: 400 });
  }

  try {
    return await runWithGeminiContext(ctx, async () => {
      const { syllabus } = await generateSyllabus({
        language: parsed.data.language,
        sections: parsed.data.sections,
      });

      // Seal hidden masteryCriteria before returning to the browser
      const sealedModules = syllabus.modules.map((m) => ({
        title: m.title,
        summary: m.summary,
        checkpoints: m.checkpoints.map((cp) => ({
          title: cp.title,
          objective: cp.objective,
          keyPoints: cp.keyPoints,
          sectionIds: cp.sectionIds,
          sealedMastery: sealPayload<SealedMasterySecret>({ masteryCriteria: cp.masteryCriteria }),
        })),
      }));

      return NextResponse.json({
        suggestedTitle: syllabus.suggestedTitle,
        modules: sealedModules,
      });
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message || "Failed to build roadmap" }, { status: 500 });
  }
}
