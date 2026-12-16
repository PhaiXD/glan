import { NextResponse } from "next/server";
import { z } from "zod";
import { extractGeminiContext, generateJson, runWithGeminiContext } from "@/lib/gemini/client";

const bodySchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      expected: z.string(),
      actual: z.string(),
    }),
  ),
});

const SCHEMA = {
  type: "object",
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        properties: {
          questionId: { type: "string" },
          correct: { type: "boolean" },
        },
        required: ["questionId", "correct"],
      },
    },
  },
  required: ["results"],
};

export async function POST(req: Request) {
  const ctx = extractGeminiContext(req);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ results: [] }, { status: 400 });
  if (parsed.data.items.length === 0) return NextResponse.json({ results: [] });

  try {
    return await runWithGeminiContext(ctx, async () => {
      const { data } = await generateJson<{ results: { questionId: string; correct: boolean }[] }>({
        tier: "instant",
        thinking: "minimal",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Grade each short answer fairly (accept equivalent phrasing, math equivalents, Thai or English):\n${JSON.stringify(parsed.data.items)}`,
              },
            ],
          },
        ],
        schema: SCHEMA,
      });
      return NextResponse.json({ results: data.results || [] });
    });
  } catch {
    return NextResponse.json({
      results: parsed.data.items.map((i) => ({ questionId: i.id, correct: false })),
    });
  }
}
