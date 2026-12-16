import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { orderKeysByHealth } from "../src/lib/gemini/client.ts";
import { getNormalizedApiKeys } from "../src/lib/local/types.ts";

describe("multi-API-key auto-rotation", () => {
  it("normalizes and deduplicates legacy single apiKey and apiKeys array", () => {
    assert.deepEqual(
      getNormalizedApiKeys({ apiKey: "k2", apiKeys: [" k1 ", "k2", "k1", ""] }),
      ["k1", "k2"],
    );
    assert.deepEqual(getNormalizedApiKeys({ apiKey: "legacy-only" }), ["legacy-only"]);
  });

  it("prioritizes healthy keys ahead of rate-limited keys on cooldown", () => {
    const now = 100_000;
    const cooldowns = new Map<string, number>([
      ["k1", now + 50_000], // k1 hit 429 recently
      ["k2", now - 1_000], // k2 cooldown already expired
      ["k3", now + 20_000], // k3 cools down sooner than k1
    ]);

    const ordered = orderKeysByHealth(["k1", "k2", "k3", "k4"], cooldowns, now);
    // Healthy keys first (k2, k4), then soonest-recovering (k3, k1)
    assert.deepEqual(ordered, ["k2", "k4", "k3", "k1"]);
  });
});
