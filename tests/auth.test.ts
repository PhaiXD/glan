import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { checkPasscode, createSessionToken, safeEqual, sha256Hex, verifySessionToken } from "../src/lib/auth.ts";

describe("auth", () => {
  before(async () => {
    process.env.SESSION_SECRET = "test-secret-0123456789abcdef";
    process.env.APP_PASSCODE_SHA256 = await sha256Hex("secret-pass");
  });

  it("verifies matching passcode and rejects wrong passcode", async () => {
    assert.equal(await checkPasscode("secret-pass"), true);
    assert.equal(await checkPasscode("wrong-pass"), false);
  });

  it("creates and verifies signed session tokens", async () => {
    const { token } = await createSessionToken();
    assert.equal(await verifySessionToken(token), true);
    assert.equal(await verifySessionToken(token + "x"), false);
    assert.equal(await verifySessionToken("1.deadbeef"), false);
    assert.equal(await verifySessionToken(undefined), false);
  });

  it("performs constant-time comparison", () => {
    assert.equal(safeEqual("abc", "abc"), true);
    assert.equal(safeEqual("abc", "abd"), false);
    assert.equal(safeEqual("abc", "ab"), false);
  });
});
