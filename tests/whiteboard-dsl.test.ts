import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  actionToSkeleton,
  evaluateMathExpr,
  latexToPrettyText,
  summarizeScene,
  type BoxRect,
} from "../src/lib/whiteboard/dsl.ts";

describe("whiteboard DSL", () => {
  it("converts LaTeX formulas into readable Unicode math", () => {
    assert.equal(latexToPrettyText("\\frac{dy}{dx} = 2x^2 + \\pi"), "(dy)/(dx) = 2x² + π");
    assert.equal(latexToPrettyText("\\int \\sqrt{x} \\, dx"), "∫ √(x) dx");
    assert.equal(latexToPrettyText("A = \\{1, 2, 3\\} \\cap B = \\emptyset"), "A = {1, 2, 3} ∩ B = ∅");
    assert.equal(latexToPrettyText("x_1 \\notin \\mathbb{R}, A \\subseteq B \\iff \\forall x"), "x₁ ∉ ℝ, A ⊆ B ⇔ ∀ x");
  });

  it("safely evaluates math expressions for plotting without eval", () => {
    assert.equal(evaluateMathExpr("x^2 - 2x + 1", 3), 4);
    assert.ok(Math.abs(evaluateMathExpr("sin(pi/2)", 0) - 1) < 1e-9);
    assert.equal(evaluateMathExpr("2*(x + 3)", 4), 14);
  });

  it("links arrows between previously drawn named shapes and plots curves", () => {
    const boxes = new Map<string, BoxRect>();
    const r1 = actionToSkeleton({ type: "rect", id: "a", x: 1, y: 1, w: 2, h: 1, text: "Input" }, boxes);
    const r2 = actionToSkeleton({ type: "rect", id: "b", x: 5, y: 1, w: 2, h: 1, text: "Output" }, boxes);
    assert.equal(r1.kind, "add");
    assert.equal(r2.kind, "add");
    assert.equal(boxes.size, 2);

    const arrow = actionToSkeleton({ type: "arrow", from: "a", to: "b", label: "f(x)" }, boxes);
    assert.equal(arrow.kind, "add");
    assert.equal(arrow.skeletons?.[0]?.type, "arrow");

    const plot = actionToSkeleton({ type: "plot", id: "p1", x: 1, y: 3, expr: "x^2", xMin: -2, xMax: 2 }, boxes);
    assert.equal(plot.kind, "add");
    assert.ok((plot.skeletons?.length ?? 0) >= 4);

    const clr = actionToSkeleton({ type: "clear" }, boxes);
    assert.equal(clr.kind, "clear");
    assert.equal(boxes.size, 0);
  });

  it("summarizes active elements and ignores deleted ones", () => {
    const summary = summarizeScene([
      { type: "text", text: "f'(x) = 2x", isDeleted: false },
      { type: "freedraw", isDeleted: false },
      { type: "text", text: "old mistake", isDeleted: true },
    ]);
    assert.ok(summary.includes("f'(x) = 2x"));
    assert.ok(!summary.includes("old mistake"));
  });
});
