import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createInitialFsrsState, reviewFsrsCard } from "../src/lib/fsrs.ts";

describe("FSRS flashcard scheduling", () => {
  it("schedules later intervals for Good/Easy than Again", () => {
    const now = new Date("2026-12-15T10:00:00.000Z");
    const init = createInitialFsrsState(now);
    const again = reviewFsrsCard(init, "again", now);
    const good = reviewFsrsCard(init, "good", now);
    const easy = reviewFsrsCard(init, "easy", now);

    assert.ok(again.due >= now.getTime());
    assert.ok(good.due >= again.due);
    assert.ok(easy.due > good.due);
  });
});
