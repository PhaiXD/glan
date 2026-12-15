import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type GenerateContentConfig,
  type GenerateContentResponse,
} from "@google/genai";

/**
 * Model router.
 * Each task has a tier; each tier maps to a comma-separated fallback chain in env.
 * On 429 / 5xx / timeout the next model in the chain is tried.
 */
export type Tier = "fast" | "instant" | "deep" | "syllabus";
export type Thinking = "minimal" | "low" | "medium" | "high";

const DEFAULT_CHAINS: Record<Tier, string> = {
  fast: "gemini-3-flash-preview,gemini-3.5-flash-lite",
  instant: "gemini-3.5-flash-lite,gemini-3-flash-preview",
  deep: "gemini-3-flash-preview,gemini-3.5-flash-lite",
  syllabus: "gemini-3-flash-preview,gemini-3.8-flash",
};

const ENV_KEYS: Record<Tier, string> = {
  fast: "MODEL_FAST",
  instant: "MODEL_INSTANT",
  deep: "MODEL_DEEP",
  syllabus: "MODEL_SYLLABUS",
};

export function modelChain(tier: Tier): string[] {
  const raw = process.env[ENV_KEYS[tier]] || DEFAULT_CHAINS[tier];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

let _ai: GoogleGenAI | null = null;
export function ai(): GoogleGenAI {
  if (!_ai) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
    _ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta" } });
  }
  return _ai;
}

function isRetryable(err: unknown): boolean {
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
  // Flash-Lite models may not support every level; LOW is safe.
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
  /** Per-attempt timeout in ms (default 90s). */
  timeoutMs?: number;
}

export class AIUnavailableError extends Error {
  constructor(public causes: string[]) {
    super("All models are busy right now. Please try again in a moment.");
  }
}

function withTimeout(config: GenerateContentConfig | undefined, timeoutMs: number): GenerateContentConfig {
  return { ...config, abortSignal: AbortSignal.timeout(timeoutMs) };
}

/** Non-streaming call with fallback chain. */
export async function generate(opts: CallOptions): Promise<{ response: GenerateContentResponse; model: string }> {
  const causes: string[] = [];
  for (const model of modelChain(opts.tier)) {
    try {
      const response = await ai().models.generateContent({
        model,
        contents: opts.contents,
        config: withTimeout(
          { ...opts.config, thinkingConfig: opts.config?.thinkingConfig ?? thinkingConfig(model, opts.thinking) },
          opts.timeoutMs ?? 90_000,
        ),
      });
      return { response, model };
    } catch (err) {
      causes.push(`${model}: ${(err as Error)?.message?.slice(0, 200)}`);
      if (!isRetryable(err)) throw err;
    }
  }
  throw new AIUnavailableError(causes);
}

/** Structured JSON call (responseJsonSchema) with fallback + one parse retry. */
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

/**
 * Streaming call with fallback. Fallback only happens if the failure occurs
 * before the first chunk arrives (so the user never sees a mixed answer).
 */
export async function* generateStream(
  opts: CallOptions,
): AsyncGenerator<{ chunk: GenerateContentResponse; model: string }> {
  const causes: string[] = [];
  for (const model of modelChain(opts.tier)) {
    let started = false;
    try {
      const stream = await ai().models.generateContentStream({
        model,
        contents: opts.contents,
        config: withTimeout(
          { ...opts.config, thinkingConfig: opts.config?.thinkingConfig ?? thinkingConfig(model, opts.thinking) },
          opts.timeoutMs ?? 120_000,
        ),
      });
      for await (const chunk of stream) {
        started = true;
        yield { chunk, model };
      }
      return;
    } catch (err) {
      if (started) throw err;
      causes.push(`${model}: ${(err as Error)?.message?.slice(0, 200)}`);
      if (!isRetryable(err)) throw err;
    }
  }
  throw new AIUnavailableError(causes);
}
