/**
 * Sanitizes leaked tool-call syntax and normalizes LaTeX math expressions so
 * KaTeX (remark-math + rehype-katex) renders EVERY math symbol cleanly.
 */

const KNOWN_LATEX_CMD =
  /\\(?:frac|dfrac|tfrac|sqrt|sum|prod|int|iint|oint|lim|log|ln|exp|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|cap|cup|setminus|subset|subseteq|supset|supseteq|in|notin|emptyset|varnothing|forall|exists|nexists|neg|lnot|land|lor|wedge|vee|implies|iff|Rightarrow|Leftarrow|Leftrightarrow|rightarrow|leftarrow|leftrightarrow|to|mapsto|cdot|times|div|pm|mp|leq|le|geq|ge|neq|ne|approx|equiv|sim|simeq|cong|propto|infty|partial|nabla|perp|parallel|angle|degree|circ|oplus|otimes|cdots|ldots|dots|therefore|because|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|mathbb|mathbf|mathrm|mathcal|text|overline|underline|hat|vec|bar|dot|binom|choose)\b/;

/**
 * Strips accidentally echoed tool calls such as:
 * - ```tool_code\nask_check_question(...)\n```
 * - ```python\nwhiteboard_draw(...)\n```
 * - bare `ask_check_question(...)` / `whiteboard_draw(...)` blocks
 */
export function stripLeakedToolCalls(text: string): string {
  if (!text) return "";

  // 1. Remove fenced code blocks that contain tool_code or our tool function names
  let out = text.replace(
    /```(?:tool_code|tool|python|py|json|js|ts|text)?\s*\n?[\s\S]*?```/gi,
    (block) => {
      if (/\b(?:ask_check_question|whiteboard_draw)\s*\(/i.test(block) || /^```tool_code\b/i.test(block)) {
        return "";
      }
      return block;
    },
  );

  // 2. Remove bare `ask_check_question(...)` or `whiteboard_draw(...)` calls using balanced parens
  out = removeBalancedCall(out, "ask_check_question");
  out = removeBalancedCall(out, "whiteboard_draw");

  return out.replace(/\n{3,}/g, "\n\n").trim();
}

function removeBalancedCall(text: string, fnName: string): string {
  const re = new RegExp(`\\b${fnName}\\s*\\(`, "g");
  let result = text;
  let match: RegExpExecArray | null;
  let guard = 0;

  while ((match = re.exec(result)) !== null && guard++ < 10) {
    const start = match.index;
    let i = start + match[0].length;
    let depth = 1;
    let inQuote: string | null = null;

    while (i < result.length && depth > 0) {
      const ch = result[i];
      if (inQuote) {
        if (ch === "\\" && i + 1 < result.length) {
          i += 2;
          continue;
        }
        if (ch === inQuote) inQuote = null;
      } else {
        if (ch === '"' || ch === "'") inQuote = ch;
        else if (ch === "(") depth++;
        else if (ch === ")") depth--;
      }
      i++;
    }

    result = result.slice(0, start) + result.slice(i);
    re.lastIndex = 0;
  }
  return result;
}

/**
 * Fixes common AI LaTeX quirks inside a math body:
 * - double-escaped backslashes from JSON (`\\cap` -> `\cap`, `\\{` -> `\{`)
 * - unescaped set literals (`{1, 2, 3}` -> `\{1, 2, 3\}`) so KaTeX renders braces instead of swallowing them!
 */
export function normalizeLatexBody(body: string): string {
  let s = body.trim();
  // Un-double escaped LaTeX commands (preserve explicit LaTeX linebreaks `\\` followed by space/newline/bracket)
  s = s.replace(/\\\\([a-zA-Z{}])/g, "\\$1");

  // Escape unescaped set braces containing comma-separated items, e.g. A = {1, 2, 3} -> A = \{1, 2, 3\}
  // Skips braces already escaped (`\{`) or immediately following a command like `\text{a, b}` or `\mathbf{...}`.
  s = s.replace(/(^|[^\\a-zA-Z])\{([^{}\\]*,[^{}\\]*)\}/g, "$1\\{$2\\}");

  // Also handle empty set written literally as `{}` right after `=` or `\in` or `,`
  s = s.replace(/([=,\s])\{\}(?=$|[\s,.)])/g, "$1\\{\\}");

  return s;
}

function normalizeProseSegment(segment: string): string {
  let s = segment;

  // 1. Convert \[ ... \] display math to $$ ... $$
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, inner: string) => `\n$$\n${normalizeLatexBody(inner)}\n$$\n`);

  // 2. Convert \( ... \) inline math to $...$
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, inner: string) => `$${normalizeLatexBody(inner)}$`);

  // 3. Normalize existing $$...$$ blocks and protect them with placeholders
  const slots: string[] = [];
  const protect = (val: string) => {
    const idx = slots.length;
    slots.push(val);
    return `\uE000MATH${idx}\uE001`;
  };

  // Protect inline code spans (`...`) first so code isn't touched
  s = s.replace(/`[^`\n]+`/g, (m) => protect(m));

  // Normalize display $$...$$
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, inner: string) =>
    protect(`\n$$\n${normalizeLatexBody(inner)}\n$$\n`),
  );

  // Normalize inline $...$ (trimming accidental spaces like `$ A \cap B $` so remark-math always parses it)
  // Avoids matching plain currency like "$5 and $10" by requiring no space immediately after $ unless content has LaTeX/math operators.
  s = s.replace(/\$([^$\n]+?)\$/g, (full, inner: string) => {
    const trimmed = inner.trim();
    if (!trimmed) return full;
    // If it starts with a digit and has spaces and no LaTeX/math operators, treat as currency (e.g., "$5 and $10")
    const looksLikeCurrency =
      /^\d+(?:[.,]\d+)?\s+[a-zA-Z]/.test(trimmed) && !/[\\^_=+\-*/<>|{}]/.test(trimmed);
    if (looksLikeCurrency) return full;
    return protect(`$${normalizeLatexBody(trimmed)}$`);
  });

  // 4. Catch bare unwrapped LaTeX commands in prose (e.g. "A \cap B", "\frac{1}{2}", "\emptyset")
  // Un-double any stray `\\cap` first in bare prose
  s = s.replace(/\\\\([a-zA-Z]+)/g, "\\$1");

  if (KNOWN_LATEX_CMD.test(s)) {
    // Wrap compact math expressions containing a known LaTeX command without swallowing surrounding English words.
    // Left operand: optional single math variable/number/paren like "A ", "x_1 ", "(A) "
    // Right continuation: math operators, single-letter vars, numbers, braced args, or chained \commands
    const leftAtom = `(?:(?:\\([A-Za-z0-9_^{}\\s,+\\-*/=]+\\)|[A-Za-z](?:_[A-Za-z0-9]+|\\^[A-Za-z0-9]+)?'?)\\s+)`;
    const cmdAtom = `\\\\[a-zA-Z]+(?:\\{[^{}]*\\})*`;
    const rightAtom = `(?:\\s*(?:[=<>+\\-*/^_(),|]|${cmdAtom}|\\{[^{}]*\\}|\\b[A-Za-z](?:_[A-Za-z0-9]+|\\^[A-Za-z0-9]+)?'?\\b|\\b\\d+(?:\\.\\d+)?\\b))`;
    const bareMathRe = new RegExp(`(?:^|(?<=\\s|\\(|:))(${leftAtom}?${cmdAtom}${rightAtom}*)`, "g");

    s = s.replace(bareMathRe, (candidate) => {
      if (!KNOWN_LATEX_CMD.test(candidate)) return candidate;
      const core = candidate.trim().replace(/[.,;:!?]+$/, "");
      const trailingPunct = candidate.trim().slice(core.length);
      const trailingSpace = candidate.match(/\s*$/)?.[0] ?? "";
      if (!core) return candidate;
      return `$${normalizeLatexBody(core)}$${trailingPunct}${trailingSpace}`;
    });
  }

  // Restore protected slots
  return s.replace(/\uE000MATH(\d+)\uE001/g, (_, idx: string) => slots[Number(idx)] ?? "");
}

/**
 * Full sanitizer + math normalizer for all Markdown rendered in GLAN.
 */
export function normalizeMathMarkdown(raw: string): string {
  if (!raw) return "";
  const cleaned = stripLeakedToolCalls(raw);
  if (!cleaned) return "";

  // Preserve real fenced code blocks verbatim; normalize everything outside them
  const parts = cleaned.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => (part.startsWith("```") && part.endsWith("```") ? part : normalizeProseSegment(part)))
    .join("");
}
