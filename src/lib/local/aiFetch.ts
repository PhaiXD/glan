"use client";

import { getLocalSettings } from "./db";

/**
 * Builds headers containing the user's Gemini API key and model routing preferences
 * for stateless `/api/ai/*` endpoints.
 */
export async function aiHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const settings = await getLocalSettings();
  const h: Record<string, string> = { ...extra };
  if (settings.apiKey.trim()) {
    h["x-gemini-api-key"] = settings.apiKey.trim();
  }
  h["x-glan-models"] = JSON.stringify(settings.models);
  return h;
}
