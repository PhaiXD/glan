import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sealPayload, unsealPayload, type SealedCheckSecret } from "../src/lib/tutor/seal.ts";

describe("AES-256-GCM sealed gatekeeper tokens", () => {
  it("seals and unseals hidden expected answers without exposing plaintext", () => {
    const secret: SealedCheckSecret = {
      checkpointId: "cp1",
      purpose: "gate",
      question: "Differentiate (3x+1)^4",
      expectedAnswer: "12(3x+1)^3",
      rubric: "Must apply power rule and multiply by inner derivative 3.",
      masteryCriteria: "Applies chain rule accurately.",
    };
    const token = sealPayload(secret);
    assert.ok(!token.includes("12(3x+1)^3"));
    assert.ok(!token.includes("power rule"));

    const decoded = unsealPayload<SealedCheckSecret>(token);
    assert.deepEqual(decoded, secret);
  });

  it("rejects tampered tokens", () => {
    const token = sealPayload({ expectedAnswer: "42" });
    const tampered = token.slice(0, -4) + "AAAA";
    assert.equal(unsealPayload(tampered), null);
    assert.equal(unsealPayload("not-a-real-token"), null);
  });
});
