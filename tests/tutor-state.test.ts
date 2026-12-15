import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyConfirmedSkip,
  applyEvaluatorVerdict,
  detectAnswerLeak,
  getFrontierCheckpoint,
  getVisualState,
  type MinimalCheckpoint,
} from "../src/lib/tutor/state.ts";

function makeRoad(): MinimalCheckpoint[] {
  return [
    { id: "cp1", idx: 0, status: "pending" },
    { id: "cp2", idx: 1, status: "pending" },
    { id: "cp3", idx: 2, status: "pending" },
  ];
}

describe("tutor gatekeeping state machine", () => {
  it("computes visual states linearly: first pending is current, rest are locked", () => {
    const cps = makeRoad();
    assert.equal(getFrontierCheckpoint(cps)?.id, "cp1");
    assert.equal(getVisualState(cps[0], cps), "current");
    assert.equal(getVisualState(cps[1], cps), "locked");
    assert.equal(getVisualState(cps[2], cps), "locked");
  });

  it("NEVER unlocks a checkpoint when evaluator verdict is partial or fail", () => {
    const cps = makeRoad();
    const failRes = applyEvaluatorVerdict({
      verdict: "fail",
      checkpointId: "cp1",
      checkpoints: cps,
      currentHintLevel: 0,
    });
    assert.equal(failRes.unlocked, false);
    assert.equal(failRes.newStatus, "pending");
    assert.equal(failRes.nextActiveCheckpointId, "cp1");
    assert.equal(failRes.nextHintLevel, 1);

    const partialRes = applyEvaluatorVerdict({
      verdict: "partial",
      checkpointId: "cp1",
      checkpoints: cps,
      currentHintLevel: 2,
    });
    assert.equal(partialRes.unlocked, false);
    assert.equal(partialRes.newStatus, "pending");
    assert.equal(partialRes.nextHintLevel, 3);

    // Hint level caps at 3
    const capped = applyEvaluatorVerdict({
      verdict: "fail",
      checkpointId: "cp1",
      checkpoints: cps,
      currentHintLevel: 3,
    });
    assert.equal(capped.nextHintLevel, 3);
  });

  it("unlocks checkpoint and advances frontier ONLY on evaluator pass", () => {
    const cps = makeRoad();
    const res = applyEvaluatorVerdict({
      verdict: "pass",
      checkpointId: "cp1",
      checkpoints: cps,
      currentHintLevel: 2,
    });
    assert.equal(res.unlocked, true);
    assert.equal(res.newStatus, "mastered");
    assert.equal(res.nextActiveCheckpointId, "cp2");
    assert.equal(res.nextHintLevel, 0);
    assert.equal(res.roadmapComplete, false);
  });

  it("marks roadmap complete when the final pending checkpoint passes", () => {
    const cps: MinimalCheckpoint[] = [
      { id: "cp1", idx: 0, status: "mastered" },
      { id: "cp2", idx: 1, status: "skipped" },
      { id: "cp3", idx: 2, status: "pending" },
    ];
    const res = applyEvaluatorVerdict({
      verdict: "pass",
      checkpointId: "cp3",
      checkpoints: cps,
      currentHintLevel: 0,
    });
    assert.equal(res.unlocked, true);
    assert.equal(res.roadmapComplete, true);
  });

  it("supports test-out on a locked checkpoint without breaking earlier frontier", () => {
    const cps = makeRoad();
    const res = applyEvaluatorVerdict({
      verdict: "pass",
      checkpointId: "cp3",
      checkpoints: cps,
      currentHintLevel: 0,
    });
    assert.equal(res.unlocked, true);
    assert.equal(res.newStatus, "mastered");
    // cp1 is still the earliest pending frontier
    assert.equal(res.nextActiveCheckpointId, "cp1");
  });

  it("marks skipped checkpoint unverified and advances frontier after confirmation", () => {
    const cps = makeRoad();
    const res = applyConfirmedSkip({ checkpointId: "cp1", checkpoints: cps });
    assert.equal(res.newStatus, "skipped");
    assert.equal(res.nextActiveCheckpointId, "cp2");
    assert.equal(res.roadmapComplete, false);

    const updated = cps.map((c) => (c.id === "cp1" ? { ...c, status: res.newStatus } : c));
    assert.equal(getVisualState(updated[0], updated), "skipped");
    assert.equal(getVisualState(updated[1], updated), "current");
    assert.equal(getVisualState(updated[2], updated), "locked");
  });

  it("detects leaked expected answers in English and Thai while allowing hints", () => {
    assert.equal(detectAnswerLeak("Great try, actually the final answer is 6x + 4.", "6x + 4"), true);
    assert.equal(detectAnswerLeak("คำตอบคือ photosynthesis นะ", "photosynthesis"), true);
    assert.equal(
      detectAnswerLeak("Almost! Think about what happens to the exponent when you differentiate $3x^2$.", "6x + 4"),
      false,
    );
  });
});
