/**
 * Sanitizes leaked tool-call syntax and normalizes LaTeX math expressions so
 * KaTeX (remark-math + rehype-katex) renders EVERY math symbol cleanly.
 */

const KNOWN_LATEX_CMD =
  /\\(?:frac|dfrac|tfrac|sqrt|sum|prod|int|iint|oint|lim|log|ln|exp|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|cap|cup|bigcap|bigcup|setminus|subset|subseteq|supset|supseteq|in|notin|emptyset|varnothing|forall|exists|nexists|neg|lnot|land|lor|wedge|vee|implies|iff|Rightarrow|Leftarrow|Leftrightarrow|rightarrow|leftarrow|leftrightarrow|to|mapsto|cdot|times|div|pm|mp|leq|le|geq|ge|neq|ne|approx|equiv|sim|simeq|cong|propto|infty|partial|nabla|perp|parallel|angle|degree|circ|oplus|otimes|cdots|ldots|dots|therefore|because|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|mathbb|mathbf|mathrm|mathcal|text|overline|underline|hat|widehat|vec|overrightarrow|bar|dot|binom|choose)\b/;

/**
 * Repairs LaTeX commands corrupted when an LLM outputs single backslashes in JSON:
 * - \b (0x08) in \bigcup, \beta, \binom, \bar, \begin, \bot, \bullet
 * - \f (0x0C) in \frac, \forall, \flat
 * - \t (0x09) in \times, \theta, \to, \tan, \text, \tau, \triangle, \therefore, \tilde, \tfrac
 * - \r (0x0D) in \rightarrow, \right, \rho, \rangle, \rceil, \rfloor
 */
export function repairJsonControlLatex(input: string): string {
  if (!input) return "";
  return input
    .replace(/\u0008(ig(?:cup|cap|oplus|otimes|vee|wedge|uplus|sqcup)|eta|inom|ar|egin|ot|ullet|mod|oldsymbol)\b/g, "\\b$1")
    .replace(/\u000C(rac|orall|lat)\b/g, "\\f$1")
    .replace(/\u0009(imes|heta|o|an|ext|au|riangle|herefore|ilde|frac|op|hicksim)\b/g, "\\t$1")
    .replace(/\u000D(ightarrow|ight|ho|angle|ceil|floor|m)\b/g, "\\r$1");
}

/**
 * Strips accidentally echoed tool calls such as:
 * - ```tool_code\nask_check_question(...)\n```
 * - ```python\nwhiteboard_draw(...)\n```
 * - bare `ask_check_question(...)` / `whiteboard_draw(...)` blocks
 */
export function stripLeakedToolCalls(text: string): string {
  if (!text) return "";

  let out = text.replace(
    /```(?:tool_code|tool|python|py|json|js|ts|text)?\s*\n?[\s\S]*?```/gi,
    (block) => {
      if (/\b(?:ask_check_question|whiteboard_draw)\s*\(/i.test(block) || /^```tool_code\b/i.test(block)) {
        return "";
      }
      return block;
    },
  );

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
 * - repairs JSON control-char corruption (\b -> \bigcup, \f -> \frac, \t -> \times, \r -> \rightarrow)
 * - double-escaped backslashes (`\\cap` -> `\cap`)
 * - unescaped set literals (`{1, 2, 3}` -> `\{1, 2, 3\}`)
 */
export function normalizeLatexBody(body: string): string {
  let s = repairJsonControlLatex(body).trim();
  s = s.replace(/\\\\([a-zA-Z{}])/g, "\\$1");
  s = s.replace(/(^|[^\\a-zA-Z])\{([^{}\\]*,[^{}\\]*)\}/g, "$1\\{$2\\}");
  s = s.replace(/([=,\s])\{\}(?=$|[\s,.)])/g, "$1\\{\\}");
  return s;
}

function normalizeProseSegment(segment: string): string {
  let s = repairJsonControlLatex(segment);

  // 1. Convert \[ ... \] display math to $$ ... $$
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, inner: string) => `\n$$\n${normalizeLatexBody(inner)}\n$$\n`);

  // 2. Convert \( ... \) inline math to $...$
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, inner: string) => `$${normalizeLatexBody(inner)}$`);

  // 3. Protect inline code & normalized math spans
  const slots: string[] = [];
  const protect = (val: string) => {
    const idx = slots.length;
    slots.push(val);
    return `\uE000MATH${idx}\uE001`;
  };

  s = s.replace(/`[^`\n]+`/g, (m) => protect(m));

  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, inner: string) =>
    protect(`\n$$\n${normalizeLatexBody(inner)}\n$$\n`),
  );

  s = s.replace(/\$([^$\n]+?)\$/g, (full, inner: string) => {
    const trimmed = inner.trim();
    if (!trimmed) return full;
    const looksLikeCurrency =
      /^\d+(?:[.,]\d+)?\s+[a-zA-Z]/.test(trimmed) && !/[\\^_=+\-*/<>|{}]/.test(trimmed);
    if (looksLikeCurrency) return full;
    return protect(`$${normalizeLatexBody(trimmed)}$`);
  });

  // 4. Catch bare unwrapped LaTeX commands in prose (e.g. "A \cap B", "f(x) = \sin x", "\emptyset")
  s = s.replace(/\\\\([a-zA-Z]+)/g, "\\$1");

  if (KNOWN_LATEX_CMD.test(s)) {
    const leftAtom = `(?:(?:[A-Za-z]\\([A-Za-z0-9,\\s]+\\)|\\([A-Za-z0-9_^{}\\s,+\\-*/=]+\\)|[A-Za-z](?:_[A-Za-z0-9]+|\\^[A-Za-z0-9]+)?'?)\\s*(?:=\\s*)?)`;
    const cmdAtom = `\\\\[a-zA-Z]+(?:\\{[^{}]*\\})*`;
    const rightAtom = `(?:\\s*(?:[=<>+\\-*/^_(),|]|${cmdAtom}|\\{[^{}]*\\}|\\b[A-Za-z](?:_[A-Za-z0-9]+|\\^[A-Za-z0-9]+)?'?\\b|\\b\\d+(?:\\.\\d+)?\\b))`;
    const bareMathRe = new RegExp(`(?:^|(?<=\\s|\\(|:))(${leftAtom}?${cmdAtom}${rightAtom}*)`, "g");

    s = s.replace(bareMathRe, (candidate) => {
      if (!KNOWN_LATEX_CMD.test(candidate)) return candidate;
      const core = candidate.trim().replace(/[.,;:!?]+$/, "");
      const trailingPunct = candidate.trim().slice(core.length);
      const trailingSpace = candidate.match(/\s*$/)?.[0] ?? "";
      if (!core) return candidate;
      return protect(`$${normalizeLatexBody(core)}$`) + trailingPunct + trailingSpace;
    });
  }

  // 5. Catch bare unwrapped exponent equations/terms like "f(x) = x^3", "f(x) = e^x", "x^2 + 1"
  if (s.includes("^")) {
    const barePowRe =
      /(?:^|(?<=\s|\(|:))((?:[A-Za-z]\([A-Za-z0-9,\s]+\)\s*=\s*)?(?:[A-Za-z0-9()]+(?:\^(?:\{[^{}]+\}|-?[A-Za-z0-9]+)))(?:\s*[+\-*/=]\s*(?:[A-Za-z0-9()]+(?:\^(?:\{[^{}]+\}|-?[A-Za-z0-9]+))?))*)/g;
    s = s.replace(barePowRe, (candidate) => {
      if (!candidate.includes("^")) return candidate;
      const core = candidate.trim().replace(/[.,;:!?]+$/, "");
      const trailingPunct = candidate.trim().slice(core.length);
      const trailingSpace = candidate.match(/\s*$/)?.[0] ?? "";
      if (!core) return candidate;
      return protect(`$${normalizeLatexBody(core)}$`) + trailingPunct + trailingSpace;
    });
  }

  return s.replace(/\uE000MATH(\d+)\uE001/g, (_, idx: string) => slots[Number(idx)] ?? "");
}

/**
 * Full sanitizer + math normalizer for all Markdown rendered in GLAN.
 */
export function normalizeMathMarkdown(raw: string): string {
  if (!raw) return "";
  const cleaned = stripLeakedToolCalls(raw);
  if (!cleaned) return "";

  const parts = cleaned.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => (part.startsWith("```") && part.endsWith("```") ? part : normalizeProseSegment(part)))
    .join("");
}
