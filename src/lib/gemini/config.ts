import { cookies } from "next/headers";
import { getDb, schema } from "@/lib/db";

export const API_KEY_COOKIE = "glan_api_key";

export const SETTING_KEYS = {
  apiKey: "gemini_api_key",
  modelFast: "model_fast",
  modelInstant: "model_instant",
  modelDeep: "model_deep",
  modelSyllabus: "model_syllabus",
} as const;

export const DEFAULT_MODEL_CHAINS = {
  fast: "gemini-3-flash-preview,gemini-3.5-flash-lite",
  instant: "gemini-3.5-flash-lite,gemini-3-flash-preview",
  deep: "gemini-3-flash-preview,gemini-3.5-flash-lite",
  syllabus: "gemini-3-flash-preview,gemini-3.5-flash-lite",
} as const;

export type KeySource = "device" | "cloud" | "env" | "none";

export interface ResolvedGeminiConfig {
  apiKey: string;
  keySource: KeySource;
  models: {
    fast: string;
    instant: string;
    deep: string;
    syllabus: string;
  };
}

let settingsCache: { map: Map<string, string>; fetchedAt: number } | null = null;
const CACHE_TTL_MS = 10_000;

export function invalidateSettingsCache() {
  settingsCache = null;
}

async function getDbSettings(): Promise<Map<string, string>> {
  if (settingsCache && Date.now() - settingsCache.fetchedAt < CACHE_TTL_MS) {
    return settingsCache.map;
  }
  const db = await getDb();
  const rows = await db.select().from(schema.settings);
  const map = new Map(rows.map((r) => [r.key, r.value]));
  settingsCache = { map, fetchedAt: Date.now() };
  return map;
}

async function getDeviceCookieKey(): Promise<string> {
  try {
    const store = await cookies();
    return (store.get(API_KEY_COOKIE)?.value || "").trim();
  } catch {
    // Outside a Next.js request context (e.g. unit tests)
    return "";
  }
}

export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return "";
  if (clean.length <= 8) return "••••••••";
  return `${clean.slice(0, 4)}••••••${clean.slice(-4)}`;
}

/**
 * Resolves the active Gemini API key and model routing chains.
 * Priority:
 * 1. Device cookie (per-browser, lets friends bring their own key)
 * 2. Cloud settings table in Turso (synced across all your devices)
 * 3. GEMINI_API_KEY env var fallback
 */
export async function resolveGeminiConfig(): Promise<ResolvedGeminiConfig> {
  const [deviceKey, dbMap] = await Promise.all([getDeviceCookieKey(), getDbSettings()]);
  const cloudKey = (dbMap.get(SETTING_KEYS.apiKey) || "").trim();
  const envKey = (process.env.GEMINI_API_KEY || "").trim();

  let apiKey = "";
  let keySource: KeySource = "none";
  if (deviceKey) {
    apiKey = deviceKey;
    keySource = "device";
  } else if (cloudKey) {
    apiKey = cloudKey;
    keySource = "cloud";
  } else if (envKey) {
    apiKey = envKey;
    keySource = "env";
  }

  return {
    apiKey,
    keySource,
    models: {
      fast: dbMap.get(SETTING_KEYS.modelFast) || process.env.MODEL_FAST || DEFAULT_MODEL_CHAINS.fast,
      instant: dbMap.get(SETTING_KEYS.modelInstant) || process.env.MODEL_INSTANT || DEFAULT_MODEL_CHAINS.instant,
      deep: dbMap.get(SETTING_KEYS.modelDeep) || process.env.MODEL_DEEP || DEFAULT_MODEL_CHAINS.deep,
      syllabus: dbMap.get(SETTING_KEYS.modelSyllabus) || process.env.MODEL_SYLLABUS || DEFAULT_MODEL_CHAINS.syllabus,
    },
  };
}
