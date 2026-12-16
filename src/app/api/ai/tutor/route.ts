import { z } from "zod";
import { extractGeminiContext, runWithGeminiContext } from "@/lib/gemini/client";
import { runStatelessTutorTurn, type StatelessTutorEvent } from "@/lib/tutor/statelessEngine";

export const maxDuration = 120;

const bodySchema = z.object({
  language: z.enum(["en", "th"]).default("en"),
  text: z.string().max(12_000).optional(),
  action: z.enum(["teach", "hint", "stuck", "explain", "testout", "review", "free"]).optional(),
  checkpointId: z.string().optional(),
  activeCheckpointId: z.string().nullable().default(null),
  checkpoints: z
    .array(
      z.object({
        id: z.string(),
        idx: z.number(),
        title: z.string(),
        objective: z.string(),
        keyPoints: z.array(z.string()).default([]),
        status: z.enum(["pending", "mastered", "skipped"]),
        sealedMastery: z.string().optional(),
      }),
    )
    .default([]),
  activeCheck: z
    .object({
      id: z.string(),
      checkpointId: z.string(),
      purpose: z.enum(["gate", "testout", "review"]),
      question: z.string(),
      mode: z.enum(["text", "whiteboard"]),
      attempts: z.number(),
      hintLevel: z.number(),
      createdAt: z.number(),
      sealedToken: z.string(),
    })
    .nullable()
    .default(null),
  sourceContext: z.string().max(40_000).default(""),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "tutor"]),
        content: z.string(),
      }),
    )
    .default([]),
  board: z
    .object({
      imageBase64: z.string().max(6_000_000),
      sceneSummary: z.string().max(12_000).optional(),
    })
    .optional(),
});

export async function POST(req: Request) {
  const ctx = extractGeminiContext(req);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return new Response(JSON.stringify({ error: "Invalid tutor request" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (ev: StatelessTutorEvent) => {
        controller.enqueue(encoder.encode(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`));
      };

      try {
        await runWithGeminiContext(ctx, () => runStatelessTutorTurn(parsed.data, send));
      } catch (err) {
        console.error("Stateless tutor SSE error:", err);
        send({
          type: "error",
          message: (err as Error)?.message || "Something went wrong while talking to the tutor.",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
