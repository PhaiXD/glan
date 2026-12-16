import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeLatexBody, normalizeMathMarkdown, stripLeakedToolCalls } from "../src/lib/math/normalize.ts";

describe("math & tool-call sanitizer", () => {
  it("strips leaked ask_check_question and whiteboard_draw code blocks and bare calls", () => {
    const leaked = `Here is the intersection concept.\n\n\`\`\`python\nask_check_question(\n  question="Given $A = {1, 2, 3, 4}$ and $B = {3, 4, 5, 6}$, list the elements in $A \\cap B$.",\n  mode="text"\n)\n\`\`\`\n\nTry it!`;
    assert.equal(stripLeakedToolCalls(leaked), "Here is the intersection concept.\n\nTry it!");

    const bare = `Great job! whiteboard_draw(actions=[{"type":"text","text":"hi"}]) Now let's continue.`;
    assert.equal(stripLeakedToolCalls(bare), "Great job!  Now let's continue.");
  });

  it("converts \\(...\\) and \\[...\\] delimiters into $...$ and $$...$$", () => {
    assert.equal(normalizeMathMarkdown("Find \\( A \\cap B \\) now."), "Find $A \\cap B$ now.");
    assert.ok(normalizeMathMarkdown("Formula: \\[x^2 + y^2 = r^2\\]").includes("$$\nx^2 + y^2 = r^2\n$$"));
  });

  it("escapes set literal braces inside math without breaking \\frac or exponents", () => {
    assert.equal(normalizeLatexBody("A = {1, 2, 3, 4}"), "A = \\{1, 2, 3, 4\\}");
    assert.equal(normalizeLatexBody("\\frac{1}{2} + x^{2}"), "\\frac{1}{2} + x^{2}");
    assert.equal(normalizeLatexBody("A = \\{1, 2\\}"), "A = \\{1, 2\\}");
  });

  it("wraps bare unwrapped LaTeX commands in prose while leaving currency and real code untouched", () => {
    const wrapped = normalizeMathMarkdown("The intersection is A \\cap B and empty is \\emptyset.");
    assert.ok(wrapped.includes("$A \\cap B$"));
    assert.ok(wrapped.includes("$\\emptyset$"));

    const currency = normalizeMathMarkdown("It costs $5 and $10 total.");
    assert.equal(currency, "It costs $5 and $10 total.");

    const code = normalizeMathMarkdown("```js\nconst x = '\\cap';\n```");
    assert.equal(code, "```js\nconst x = '\\cap';\n```");
  });

  it("un-doubles JSON-escaped backslashes inside math", () => {
    assert.equal(normalizeMathMarkdown("Compute $A \\\\cap B$ and $\\\\frac{1}{2}$."), "Compute $A \\cap B$ and $\\frac{1}{2}$.");
  });

  it("repairs JSON control-character LaTeX corruption (\\b in \\bigcup, \\f in \\frac, \\t in \\times, \\r in \\rightarrow)", () => {
    const corrupted = "What does the union $A \u0008igcup B$ and $\u000Crac{1}{2} \u0009imes x \u000Dightarrow y$ represent?";
    const fixed = normalizeMathMarkdown(corrupted);
    assert.ok(fixed.includes("$A \\bigcup B$"));
    assert.ok(fixed.includes("$\\frac{1}{2} \\times x \\rightarrow y$"));
  });

  it("wraps bare math function options like f(x) = x^3, f(x) = \\sin x, and f(x) = e^x", () => {
    assert.equal(normalizeMathMarkdown("f(x) = x^3"), "$f(x) = x^3$");
    assert.equal(normalizeMathMarkdown("f(x) = \\sin x"), "$f(x) = \\sin x$");
    assert.equal(normalizeMathMarkdown("f(x) = e^x"), "$f(x) = e^x$");
  });
});
