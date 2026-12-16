"use client";

import { getLocalSettings } from "./db";
import { getNormalizedApiKeys } from "./types";

/**
 * Builds headers containing all configured Gemini API keys (for automatic failover)
 * and model routing preferences for stateless `/api/ai/*` endpoints.
 */
export async function aiHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const settings = await getLocalSettings();
  const keys = getNormalizedApiKeys(settings);
  const h: Record<string, string> = { ...extra };
  if (keys.length > 0) {
    h["x-gemini-api-key"] = keys[0];
    h["x-gemini-api-keys"] = JSON.stringify(keys);
  }
  h["x-glan-models"] = JSON.stringify(settings.models);
  return h;
}
