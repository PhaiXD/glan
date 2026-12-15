import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type GenerateContentConfig,
  type GenerateContentResponse,
} from "@google/genai";
import { resolveGeminiConfig } from "./config";

/**
 * Model router.
 * Reads the Gemini API key & model chains dynamically from device cookie -> Turso settings -> env.
 * On 404 / 429 / 5xx / timeout the next model in the chain is tried.
 */
export type Tier = "fast" | "instant" | "deep" | "syllabus";
export type Thinking = "minimal" | "low" | "medium" | "high";

export class MissingApiKeyError extends Error {
  constructor() {
    super("No Gemini API key configured. Open Settings (⚙) to add your API key.");
    this.name = "MissingApiKeyError";
  }
}

export class AIUnavailableError extends Error {
  constructor(public causes: string[]) {
    super("All models are busy right now. Please try again in a moment.");
    this.name = "AIUnavailableError";
  }
}

const clientCache = new Map<string, GoogleGenAI>();

export async function getAiClient(): Promise<{ client: GoogleGenAI; chains: Record<Tier, string[]> }> {
  const cfg = await resolveGeminiConfig();
  if (!cfg.apiKey) {
    throw new MissingApiKeyError();
  }
  let client = clientCache.get(cfg.apiKey);
  if (!client) {
    client = new GoogleGenAI({ apiKey: cfg.apiKey, httpOptions: { apiVersion: "v1beta" } });
    // Keep cache bounded
    if (clientCache.size > 12) clientCache.clear();
    clientCache.set(cfg.apiKey, client);
  }
  const split = (s: string) =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);

  return {
    client,
    chains: {
      fast: split(cfg.models.fast),
      instant: split(cfg.models.instant),
      deep: split(cfg.models.deep),
      syllabus: split(cfg.models.syllabus),
    },
  };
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

/** Non-streaming call with fallback chain. */
export async function generate(opts: CallOptions): Promise<{ response: GenerateContentResponse; model: string }> {
  const { client, chains } = await getAiClient();
  const defaultTimeout = opts.tier === "syllabus" ? 45_000 : opts.tier === "deep" ? 45_000 : 30_000;
  const causes: string[] = [];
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
 * before the first chunk arrives.
 */
export async function* generateStream(
  opts: CallOptions,
): AsyncGenerator<{ chunk: GenerateContentResponse; model: string }> {
  const { client, chains } = await getAiClient();
  const causes: string[] = [];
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
      causes.push(`${model}: ${(err as Error)?.message?.slice(0, 200)}`);
      if (!isRetryable(err)) throw err;
    }
  }
  throw new AIUnavailableError(causes);
}
