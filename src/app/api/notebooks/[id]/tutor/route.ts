import { z } from "zod";
import { runTutorTurn, type TutorEvent } from "@/lib/tutor/engine";

export const maxDuration = 120;

const bodySchema = z.object({
  text: z.string().max(12_000).optional(),
  action: z.enum(["teach", "hint", "stuck", "explain", "testout", "review", "free"]).optional(),
  checkpointId: z.string().optional(),
  board: z
    .object({
      imageBase64: z.string().max(6_000_000),
      sceneSummary: z.string().max(12_000).optional(),
    })
    .optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: notebookId } = await ctx.params;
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
      const send = (ev: TutorEvent) => {
        const line = `event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`;
        controller.enqueue(encoder.encode(line));
      };

      try {
        await runTutorTurn(
          {
            notebookId,
            text: parsed.data.text,
            action: parsed.data.action,
            checkpointId: parsed.data.checkpointId,
            board: parsed.data.board,
          },
          send,
        );
      } catch (err) {
        console.error("Tutor SSE error:", err);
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
