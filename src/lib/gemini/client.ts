import { AsyncLocalStorage } from "node:async_hooks";
import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type GenerateContentConfig,
  type GenerateContentResponse,
} from "@google/genai";

export type Tier = "fast" | "instant" | "deep" | "syllabus";
export type Thinking = "minimal" | "low" | "medium" | "high";

export const DEFAULT_MODELS = {
  fast: "gemini-3-flash-preview,gemini-3.5-flash-lite",
  instant: "gemini-3.5-flash-lite,gemini-3-flash-preview",
  deep: "gemini-3-flash-preview,gemini-3.5-flash-lite",
  syllabus: "gemini-3-flash-preview,gemini-3.5-flash-lite",
};

export interface GeminiRequestContext {
  apiKey: string;
  apiKeys?: string[];
  models?: Partial<Record<Tier, string>>;
}

const ctxStorage = new AsyncLocalStorage<GeminiRequestContext>();

export function runWithGeminiContext<T>(ctx: GeminiRequestContext, fn: () => Promise<T>): Promise<T> {
  return ctxStorage.run(ctx, fn);
}

function dedupeKeys(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of list) {
    const clean = k.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

/** Extracts per-request Gemini API key pool and optional model overrides from HTTP headers. */
export function extractGeminiContext(req: Request): GeminiRequestContext {
  const keys: string[] = [];

  const rawList = req.headers.get("x-gemini-api-keys");
  if (rawList) {
    try {
      const parsed = JSON.parse(rawList);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === "string") keys.push(item);
        }
      }
    } catch {
      // Ignore malformed list
    }
  }

  const singleHeader = (req.headers.get("x-gemini-api-key") || "").trim();
  if (singleHeader) keys.push(singleHeader);

  const envKey = (process.env.GEMINI_API_KEY || "").trim();
  if (envKey) {
    // Support comma-separated env keys too
    for (const k of envKey.split(",")) keys.push(k);
  }

  const cleanKeys = dedupeKeys(keys);

  let models: Partial<Record<Tier, string>> | undefined;
  const rawModels = req.headers.get("x-glan-models");
  if (rawModels) {
    try {
      const parsed = JSON.parse(rawModels) as Partial<Record<Tier, string>>;
      if (parsed && typeof parsed === "object") models = parsed;
    } catch {
      // Ignore malformed header
    }
  }
  return { apiKey: cleanKeys[0] || "", apiKeys: cleanKeys, models };
}

export class MissingApiKeyError extends Error {
  constructor() {
    super("No Gemini API key set. Open Settings (⚙) to add your API key.");
    this.name = "MissingApiKeyError";
  }
}

export class AIUnavailableError extends Error {
  causes: string[];
  constructor(causes: string[], keyCount = 1) {
    super(
      keyCount > 1
        ? `All ${keyCount} API keys are currently rate-limited or busy. Please try again in a moment.`
        : "All models are busy or rate-limited right now. Try adding another API key in Settings or retry in a moment.",
    );
    this.name = "AIUnavailableError";
    this.causes = causes;
  }
}

const clientCache = new Map<string, GoogleGenAI>();
/** Per-key cooldown expiry timestamp (ms) when a key hits 429/quota or auth failure. */
const keyCooldownUntil = new Map<string, number>();

const QUOTA_COOLDOWN_MS = 60_000;
const AUTH_COOLDOWN_MS = 5 * 60_000;

/**
 * Pure helper: orders healthy (non-cooled-down) keys first, followed by keys
 * whose cooldown expires soonest (as a last-resort fallback).
 */
export function orderKeysByHealth(
  keys: string[],
  cooldowns: Map<string, number>,
  now = Date.now(),
): string[] {
  const healthy: string[] = [];
  const cooling: { key: string; until: number }[] = [];

  for (const k of keys) {
    const until = cooldowns.get(k) ?? 0;
    if (until <= now) healthy.push(k);
    else cooling.push({ key: k, until });
  }
  cooling.sort((a, b) => a.until - b.until);
  return [...healthy, ...cooling.map((c) => c.key)];
}

function getClientForKey(apiKey: string): GoogleGenAI {
  let client = clientCache.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta" } });
    if (clientCache.size > 24) clientCache.clear();
    clientCache.set(apiKey, client);
  }
  return client;
}

function resolveRequestPool(): { keys: string[]; chains: Record<Tier, string[]> } {
  const ctx = ctxStorage.getStore();
  const rawKeys = [
    ...(ctx?.apiKeys ?? []),
    ctx?.apiKey || "",
    ...(process.env.GEMINI_API_KEY || "").split(","),
  ];
  const keys = dedupeKeys(rawKeys);
  if (keys.length === 0) {
    throw new MissingApiKeyError();
  }

  const split = (s: string) =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);

  return {
    keys: orderKeysByHealth(keys, keyCooldownUntil),
    chains: {
      fast: split(ctx?.models?.fast || process.env.MODEL_FAST || DEFAULT_MODELS.fast),
      instant: split(ctx?.models?.instant || process.env.MODEL_INSTANT || DEFAULT_MODELS.instant),
      deep: split(ctx?.models?.deep || process.env.MODEL_DEEP || DEFAULT_MODELS.deep),
      syllabus: split(ctx?.models?.syllabus || process.env.MODEL_SYLLABUS || DEFAULT_MODELS.syllabus),
    },
  };
}

/** Returns the healthiest primary client (used for file uploads). */
export async function getAiClient(): Promise<{ client: GoogleGenAI; chains: Record<Tier, string[]> }> {
  const { keys, chains } = resolveRequestPool();
  return { client: getClientForKey(keys[0]), chains };
}

function isQuotaOrAuthError(err: unknown): "quota" | "auth" | null {
  const e = err as { status?: number; code?: number; message?: string };
  const status = e?.status ?? e?.code;
  const msg = String(e?.message || "");
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate.?limit|429/i.test(msg)) return "quota";
  if (status === 401 || status === 403 || /API_KEY_INVALID|invalid api key|PERMISSION_DENIED/i.test(msg)) {
    return "auth";
  }
  return null;
}

function isRetryableModelError(err: unknown): boolean {
  const e = err as { status?: number; code?: number; message?: string; name?: string };
  const status = e?.status ?? e?.code;
  if (status === 404 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) return true;
  if (e?.name === "AbortError" || e?.name === "TimeoutError") return true;
  const msg = String(e?.message || "");
  return /NOT_FOUND|RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded|high demand|timed? ?out|ETIMEDOUT|ECONNRESET|fetch failed|404|429|503/i.test(
    msg,
  );
}

const THINKING_MAP: Record<Thinking, ThinkingLevel> = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

function thinkingConfig(model: string, thinking?: Thinking): GenerateContentConfig["thinkingConfig"] {
  if (!thinking) return undefined;
  if (/lite/i.test(model) && (thinking === "high" || thinking === "medium")) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  return { thinkingLevel: THINKING_MAP[thinking] };
}

export interface CallOptions {
  tier: Tier;
  contents: Content[] | string;
  config?: GenerateContentConfig;
  thinking?: Thinking;
  timeoutMs?: number;
}

function withTimeout(config: GenerateContentConfig | undefined, timeoutMs: number): GenerateContentConfig {
  return { ...config, abortSignal: AbortSignal.timeout(timeoutMs) };
}

/** Non-streaming call with automatic API key failover + model fallback chain. */
export async function generate(opts: CallOptions): Promise<{ response: GenerateContentResponse; model: string }> {
  const { keys, chains } = resolveRequestPool();
  const defaultTimeout = opts.tier === "syllabus" ? 45_000 : opts.tier === "deep" ? 45_000 : 30_000;
  const causes: string[] = [];

  for (let ki = 0; ki < keys.length; ki++) {
    const apiKey = keys[ki];
    const client = getClientForKey(apiKey);

    for (const model of chains[opts.tier]) {
      try {
        const response = await client.models.generateContent({
          model,
          contents: opts.contents,
          config: withTimeout(
            { ...opts.config, thinkingConfig: opts.config?.thinkingConfig ?? thinkingConfig(model, opts.thinking) },
            opts.timeoutMs ?? defaultTimeout,
          ),
        });
        return { response, model };
      } catch (err) {
        causes.push(`key#${ki + 1}/${model}: ${(err as Error)?.message?.slice(0, 180)}`);
        const keyErr = isQuotaOrAuthError(err);
        if (keyErr) {
          keyCooldownUntil.set(
            apiKey,
            Date.now() + (keyErr === "auth" ? AUTH_COOLDOWN_MS : QUOTA_COOLDOWN_MS),
          );
          // On auth failure, skip all remaining models on this key and immediately try next key
          if (keyErr === "auth") break;
          // On 429 quota, if we have another key, immediately rotate to next key on the primary model!
          if (keys.length > 1) break;
        }
        if (!isRetryableModelError(err)) throw err;
      }
    }
  }
  throw new AIUnavailableError(causes, keys.length);
}

/** Structured JSON call (responseJsonSchema) with key failover + one parse retry. */
export async function generateJson<T>(opts: CallOptions & { schema: unknown }): Promise<{ data: T; model: string }> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { response, model } = await generate({
      ...opts,
      config: { ...opts.config, responseMimeType: "application/json", responseJsonSchema: opts.schema },
    });
    const text = response.text ?? "";
    try {
      return { data: JSON.parse(stripFences(text)) as T, model };
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Model returned invalid JSON: ${(lastErr as Error)?.message}`);
}

function stripFences(s: string): string {
  const t = s.trim();
  if (t.startsWith("```")) return t.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  return t;
}

/** Streaming call with automatic API key failover + model fallback before first chunk. */
export async function* generateStream(
  opts: CallOptions,
): AsyncGenerator<{ chunk: GenerateContentResponse; model: string }> {
  const { keys, chains } = resolveRequestPool();
  const causes: string[] = [];

  for (let ki = 0; ki < keys.length; ki++) {
    const apiKey = keys[ki];
    const client = getClientForKey(apiKey);

    for (const model of chains[opts.tier]) {
      let started = false;
      try {
        const stream = await client.models.generateContentStream({
          model,
          contents: opts.contents,
          config: withTimeout(
            { ...opts.config, thinkingConfig: opts.config?.thinkingConfig ?? thinkingConfig(model, opts.thinking) },
            opts.timeoutMs ?? 60_000,
          ),
        });
        for await (const chunk of stream) {
          started = true;
          yield { chunk, model };
        }
        return;
      } catch (err) {
        if (started) throw err;
        causes.push(`key#${ki + 1}/${model}: ${(err as Error)?.message?.slice(0, 180)}`);
        const keyErr = isQuotaOrAuthError(err);
        if (keyErr) {
          keyCooldownUntil.set(
            apiKey,
            Date.now() + (keyErr === "auth" ? AUTH_COOLDOWN_MS : QUOTA_COOLDOWN_MS),
          );
          if (keyErr === "auth" || keys.length > 1) break;
        }
        if (!isRetryableModelError(err)) throw err;
      }
    }
  }
  throw new AIUnavailableError(causes, keys.length);
}
