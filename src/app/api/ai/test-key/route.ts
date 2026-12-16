import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { apiKey?: string };
  const key = (body.apiKey || req.headers.get("x-gemini-api-key") || "").trim();
  if (!key) {
    return NextResponse.json({ ok: false, error: "Please enter a Gemini API key." }, { status: 400 });
  }
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=5", {
      headers: { "x-goog-api-key": key },
      signal: AbortSignal.timeout(12_000),
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      return NextResponse.json(
        { ok: false, error: err?.error?.message || `Gemini returned HTTP ${r.status}` },
        { status: 400 },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error)?.message || "Connection failed" }, { status: 500 });
  }
}
