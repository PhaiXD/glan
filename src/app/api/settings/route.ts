import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { isPasscodeEnabled } from "@/lib/auth";
import {
  API_KEY_COOKIE,
  invalidateSettingsCache,
  maskApiKey,
  resolveGeminiConfig,
  SETTING_KEYS,
} from "@/lib/gemini/config";

export async function GET() {
  const cfg = await resolveGeminiConfig();
  return NextResponse.json({
    hasKey: Boolean(cfg.apiKey),
    keySource: cfg.keySource,
    maskedKey: maskApiKey(cfg.apiKey),
    models: cfg.models,
    passcodeEnabled: isPasscodeEnabled(),
  });
}

const putSchema = z.object({
  apiKey: z.string().trim().max(300).optional(),
  scope: z.enum(["cloud", "device"]).default("device"),
  clearKey: z.boolean().optional(),
  models: z
    .object({
      fast: z.string().trim().min(1).max(200).optional(),
      deep: z.string().trim().min(1).max(200).optional(),
      syllabus: z.string().trim().min(1).max(200).optional(),
    })
    .optional(),
});

async function upsertSetting(key: string, value: string) {
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}

export async function PUT(req: Request) {
  const parsed = putSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid settings" }, { status: 400 });

  const db = await getDb();
  const { apiKey, scope, clearKey, models } = parsed.data;
  let setCookieVal: string | null = null;
  let clearCookie = false;

  if (clearKey) {
    await db.delete(schema.settings).where(eq(schema.settings.key, SETTING_KEYS.apiKey));
    clearCookie = true;
  } else if (apiKey) {
    if (scope === "cloud") {
      await upsertSetting(SETTING_KEYS.apiKey, apiKey);
      // Clear per-device override so this browser uses the updated cloud key too
      clearCookie = true;
    } else {
      setCookieVal = apiKey;
    }
  }

  if (models) {
    if (models.fast) await upsertSetting(SETTING_KEYS.modelFast, models.fast);
    if (models.deep) await upsertSetting(SETTING_KEYS.modelDeep, models.deep);
    if (models.syllabus) await upsertSetting(SETTING_KEYS.modelSyllabus, models.syllabus);
  }

  invalidateSettingsCache();

  const res = NextResponse.json({ ok: true });
  if (setCookieVal) {
    res.cookies.set(API_KEY_COOKIE, setCookieVal, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  } else if (clearCookie) {
    res.cookies.set(API_KEY_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
  }
  return res;
}

const testSchema = z.object({
  apiKey: z.string().trim().max(300).optional(),
});

/** Live-validates a Gemini API key against the Models endpoint. */
export async function POST(req: Request) {
  const parsed = testSchema.safeParse(await req.json().catch(() => ({})));
  const cfg = await resolveGeminiConfig();
  const keyToTest = parsed.success && parsed.data.apiKey ? parsed.data.apiKey : cfg.apiKey;

  if (!keyToTest) {
    return NextResponse.json({ ok: false, error: "Please enter a Gemini API key first." }, { status: 400 });
  }

  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=5", {
      headers: { "x-goog-api-key": keyToTest },
      signal: AbortSignal.timeout(12_000),
    });
    if (!r.ok) {
      const body = await r.json().catch(() => ({}));
      const msg = body?.error?.message || `Gemini returned HTTP ${r.status}`;
      return NextResponse.json({ ok: false, error: msg }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error)?.message || "Connection failed" }, { status: 500 });
  }
}
