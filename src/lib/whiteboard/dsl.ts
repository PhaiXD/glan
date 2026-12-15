import type { WhiteboardAction } from "@/components/workspace/WorkspaceContext";

export const GRID_X = 80;
export const GRID_Y = 75;
export const OFFSET_X = 60;
export const OFFSET_Y = 50;

export interface BoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Converts common LaTeX notation into clean, legible Unicode math for Excalidraw canvas text
 * (works 100% reliably on iPad Safari & PNG exports without external font issues).
 */
export function latexToPrettyText(latex: string): string {
  let s = latex.trim();
  // \frac{a}{b} -> (a)/(b)
  for (let i = 0; i < 4; i++) {
    s = s.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)");
    s = s.replace(/\\sqrt\{([^{}]+)\}/g, "√($1)");
  }
  const replacements: [RegExp, string][] = [
    [/\\alpha/g, "α"],
    [/\\beta/g, "β"],
    [/\\gamma/g, "γ"],
    [/\\delta/g, "δ"],
    [/\\Delta/g, "Δ"],
    [/\\theta/g, "θ"],
    [/\\lambda/g, "λ"],
    [/\\mu/g, "μ"],
    [/\\pi/g, "π"],
    [/\\sigma/g, "σ"],
    [/\\Sigma/g, "Σ"],
    [/\\omega/g, "ω"],
    [/\\Omega/g, "Ω"],
    [/\\infty/g, "∞"],
    [/\\int/g, "∫"],
    [/\\sum/g, "∑"],
    [/\\prod/g, "∏"],
    [/\\partial/g, "∂"],
    [/\\nabla/g, "∇"],
    [/\\pm/g, "±"],
    [/\\times/g, "×"],
    [/\\cdot/g, "·"],
    [/\\div/g, "÷"],
    [/\\leq|\\le/g, "≤"],
    [/\\geq|\\ge/g, "≥"],
    [/\\neq|\\ne/g, "≠"],
    [/\\approx/g, "≈"],
    [/\\rightarrow|\\to/g, "→"],
    [/\\Rightarrow/g, "⇒"],
    [/\\leftarrow/g, "←"],
    [/\\leftrightarrow/g, "↔"],
    [/\\in/g, "∈"],
    [/\\subset/g, "⊂"],
    [/\\cup/g, "∪"],
    [/\\cap/g, "∩"],
    [/\\forall/g, "∀"],
    [/\\exists/g, "∃"],
    [/\\left|\\right/g, ""],
    [/\\text\{([^{}]+)\}/g, "$1"],
    [/\\mathrm\{([^{}]+)\}/g, "$1"],
    [/\\mathbf\{([^{}]+)\}/g, "$1"],
    [/\\,/g, " "],
    [/\\;/g, " "],
  ];
  for (const [re, rep] of replacements) s = s.replace(re, rep);

  const supMap: Record<string, string> = {
    "0": "⁰",
    "1": "¹",
    "2": "²",
    "3": "³",
    "4": "⁴",
    "5": "⁵",
    "6": "⁶",
    "7": "⁷",
    "8": "⁸",
    "9": "⁹",
    "+": "⁺",
    "-": "⁻",
    "n": "ⁿ",
    "x": "ˣ",
  };
  s = s.replace(/\^([0-9+\-nx])/g, (_, ch: string) => supMap[ch] ?? `^${ch}`);
  s = s.replace(/\^\{([0-9+\-nx]+)\}/g, (_, grp: string) =>
    [...grp].map((ch) => supMap[ch] ?? ch).join(""),
  );
  s = s.replace(/[{}]/g, "");
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Safe recursive-descent math expression evaluator for function plotting (NO eval / Function).
 * Supports +, -, *, /, ^, parentheses, x, pi, e, sin, cos, tan, sqrt, abs, log, ln, exp.
 */
export function evaluateMathExpr(expr: string, xVal: number): number {
  const tokens = tokenizeMath(expr);
  let pos = 0;

  function peek() {
    return tokens[pos];
  }
  function consume() {
    return tokens[pos++];
  }

  function parseExpr(): number {
    let left = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek() === "*" || peek() === "/") {
      const op = consume();
      const right = parsePower();
      left = op === "*" ? left * right : left / right;
    }
    return left;
  }

  function parsePower(): number {
    let base = parseUnary();
    if (peek() === "^") {
      consume();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() === "-") {
      consume();
      return -parseUnary();
    }
    if (peek() === "+") {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) return NaN;
    if (tok === "(") {
      consume();
      const val = parseExpr();
      if (peek() === ")") consume();
      return val;
    }
    if (/^\d/.test(tok)) {
      consume();
      return Number(tok);
    }
    if (/^[a-zA-Z]+$/.test(tok)) {
      consume();
      const lower = tok.toLowerCase();
      if (lower === "x") return xVal;
      if (lower === "pi") return Math.PI;
      if (lower === "e") return Math.E;
      // Function call: sin(...)
      if (peek() === "(") {
        consume();
        const arg = parseExpr();
        if (peek() === ")") consume();
        switch (lower) {
          case "sin":
            return Math.sin(arg);
          case "cos":
            return Math.cos(arg);
          case "tan":
            return Math.tan(arg);
          case "sqrt":
            return Math.sqrt(arg);
          case "abs":
            return Math.abs(arg);
          case "ln":
          case "log":
            return Math.log(arg);
          case "log10":
            return Math.log10(arg);
          case "exp":
            return Math.exp(arg);
          default:
            return NaN;
        }
      }
      return NaN;
    }
    return NaN;
  }

  return parseExpr();
}

function tokenizeMath(raw: string): string[] {
  const s = raw.replace(/\*\*/g, "^").replace(/Math\./g, "");
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if ("+-*/^()".includes(c)) {
      out.push(c);
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      let num = "";
      while (i < s.length && /[0-9.]/.test(s[i])) num += s[i++];
      // Handle implicit multiplication like "2x" -> "2", "*", "x"
      out.push(num);
      if (i < s.length && /[a-zA-Z(]/.test(s[i])) out.push("*");
      continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      let id = "";
      while (i < s.length && /[a-zA-Z0-9]/.test(s[i])) id += s[i++];
      out.push(id);
      continue;
    }
    i++;
  }
  return out;
}

export interface SkeletonDescriptor {
  kind: "add" | "clear" | "erase";
  targetId?: string;
  formulaLatex?: string;
  skeletons?: Record<string, unknown>[];
}

function gx(v: number | undefined, fallback = 1): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return OFFSET_X + n * GRID_X;
}

function gy(v: number | undefined, fallback = 1): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return OFFSET_Y + n * GRID_Y;
}

/**
 * Converts a single AI WhiteboardAction into Excalidraw element skeletons.
 * Maintains `boxMap` across actions so arrows/highlights can reference earlier IDs cleanly.
 */
export function actionToSkeleton(
  action: WhiteboardAction,
  boxMap: Map<string, BoxRect>,
): SkeletonDescriptor {
  if (action.type === "clear") {
    boxMap.clear();
    return { kind: "clear" };
  }

  if (action.type === "erase") {
    const id = action.targetId || action.id;
    if (id) boxMap.delete(id);
    return { kind: "erase", targetId: id };
  }

  const id = action.id || `ai-${Math.random().toString(36).slice(2, 9)}`;
  const strokeColor = action.color || "#1f1f1f";

  if (action.type === "text") {
    const x = gx(action.x, 1);
    const y = gy(action.y, 1);
    const text = String(action.text || "");
    boxMap.set(id, { x, y, w: Math.max(80, text.length * 10), h: 32 });
    return {
      kind: "add",
      skeletons: [
        {
          id,
          type: "text",
          x,
          y,
          text,
          fontSize: 20,
          strokeColor,
        },
      ],
    };
  }

  if (action.type === "rect" || action.type === "ellipse") {
    const x = gx(action.x, 1);
    const y = gy(action.y, 1);
    const w = (typeof action.w === "number" && action.w > 0 ? action.w : 2.6) * GRID_X;
    const h = (typeof action.h === "number" && action.h > 0 ? action.h : 1.1) * GRID_Y;
    boxMap.set(id, { x, y, w, h });

    const el: Record<string, unknown> = {
      id,
      type: action.type === "rect" ? "rectangle" : "ellipse",
      x,
      y,
      width: w,
      height: h,
      strokeColor: action.color || "#0b57d0",
      backgroundColor: action.bg || "#e8f0fe",
      fillStyle: "solid",
      strokeWidth: 2,
      roundness: action.type === "rect" ? { type: 3 } : undefined,
    };
    if (action.text) {
      el.label = { text: action.text, fontSize: 16, strokeColor: "#1f1f1f" };
    }
    return { kind: "add", skeletons: [el] };
  }

  if (action.type === "formula") {
    const x = gx(action.x, 1.5);
    const y = gy(action.y, 1.5);
    const latex = String(action.latex || action.text || "");
    const pretty = latexToPrettyText(latex);
    const w = Math.max(200, Math.min(540, pretty.length * 13 + 48));
    const h = 64;
    boxMap.set(id, { x, y, w, h });
    return {
      kind: "add",
      formulaLatex: latex,
      skeletons: [
        {
          id,
          type: "rectangle",
          x,
          y,
          width: w,
          height: h,
          strokeColor: action.color || "#0b57d0",
          backgroundColor: action.bg || "#f0f4f9",
          fillStyle: "solid",
          strokeWidth: 2,
          roundness: { type: 3 },
          label: { text: pretty, fontSize: 20, strokeColor: "#0b57d0" },
        },
      ],
    };
  }

  if (action.type === "arrow" || action.type === "line") {
    let x1 = gx(action.x, 2);
    let y1 = gy(action.y, 2);
    let x2 = gx(action.x2, 5);
    let y2 = gy(action.y2, 2);

    if (action.from && boxMap.has(action.from) && action.to && boxMap.has(action.to)) {
      const a = boxMap.get(action.from)!;
      const b = boxMap.get(action.to)!;
      const acx = a.x + a.w / 2;
      const acy = a.y + a.h / 2;
      const bcx = b.x + b.w / 2;
      const bcy = b.y + b.h / 2;
      if (Math.abs(bcx - acx) >= Math.abs(bcy - acy)) {
        // Horizontal connection
        x1 = bcx >= acx ? a.x + a.w + 4 : a.x - 4;
        y1 = acy;
        x2 = bcx >= acx ? b.x - 4 : b.x + b.w + 4;
        y2 = bcy;
      } else {
        // Vertical connection
        x1 = acx;
        y1 = bcy >= acy ? a.y + a.h + 4 : a.y - 4;
        x2 = bcx;
        y2 = bcy >= acy ? b.y - 4 : b.y + b.h + 4;
      }
    }

    const el: Record<string, unknown> = {
      id,
      type: action.type,
      x: x1,
      y: y1,
      width: x2 - x1,
      height: y2 - y1,
      points: [
        [0, 0],
        [x2 - x1, y2 - y1],
      ],
      strokeColor: action.color || "#3c4043",
      strokeWidth: 2,
    };
    if (action.type === "arrow" && action.label) {
      el.label = { text: action.label, fontSize: 14, strokeColor: "#5f6368" };
    }
    return { kind: "add", skeletons: [el] };
  }

  if (action.type === "highlight") {
    const target = action.targetId ? boxMap.get(action.targetId) : undefined;
    const x = target ? target.x - 10 : gx(action.x, 1);
    const y = target ? target.y - 10 : gy(action.y, 1);
    const w = target ? target.w + 20 : (action.w ?? 2.5) * GRID_X;
    const h = target ? target.h + 20 : (action.h ?? 1.2) * GRID_Y;
    return {
      kind: "add",
      skeletons: [
        {
          id,
          type: "rectangle",
          x,
          y,
          width: w,
          height: h,
          strokeColor: action.color || "#b06000",
          backgroundColor: action.bg || "#fef7e0",
          fillStyle: "solid",
          strokeStyle: "dashed",
          opacity: 60,
          strokeWidth: 2,
          roundness: { type: 3 },
        },
      ],
    };
  }

  if (action.type === "plot") {
    const x = gx(action.x, 1);
    const y = gy(action.y, 1);
    const w = (typeof action.w === "number" && action.w > 0 ? action.w : 5) * GRID_X;
    const h = (typeof action.h === "number" && action.h > 0 ? action.h : 3.5) * GRID_Y;
    const xMin = typeof action.xMin === "number" ? action.xMin : -5;
    const xMax = typeof action.xMax === "number" && action.xMax > xMin ? action.xMax : 5;
    const expr = String(action.expr || "x");

    const samples = 48;
    const rawPts: [number, number][] = [];
    for (let i = 0; i <= samples; i++) {
      const xv = xMin + (i / samples) * (xMax - xMin);
      const yv = evaluateMathExpr(expr, xv);
      if (Number.isFinite(yv) && Math.abs(yv) < 1e4) {
        rawPts.push([xv, yv]);
      }
    }

    if (rawPts.length < 2) return { kind: "add", skeletons: [] };

    let yMin = Math.min(...rawPts.map((p) => p[1]), 0);
    let yMax = Math.max(...rawPts.map((p) => p[1]), 0);
    if (Math.abs(yMax - yMin) < 1e-6) {
      yMin -= 1;
      yMax += 1;
    }
    const padY = (yMax - yMin) * 0.1;
    yMin -= padY;
    yMax += padY;

    const mapX = (xv: number) => ((xv - xMin) / (xMax - xMin)) * w;
    const mapY = (yv: number) => h - ((yv - yMin) / (yMax - yMin)) * h;

    const firstPx = mapX(rawPts[0][0]);
    const firstPy = mapY(rawPts[0][1]);
    const relPts = rawPts.map(([xv, yv]) => [mapX(xv) - firstPx, mapY(yv) - firstPy]);

    const axisY = Math.max(0, Math.min(h, mapY(0)));
    const axisX = Math.max(0, Math.min(w, mapX(0)));
    boxMap.set(id, { x, y, w, h });

    return {
      kind: "add",
      skeletons: [
        // Frame
        {
          id: `${id}-frame`,
          type: "rectangle",
          x: x - 12,
          y: y - 12,
          width: w + 24,
          height: h + 38,
          strokeColor: "#e3e8ef",
          backgroundColor: "#ffffff",
          fillStyle: "solid",
          strokeWidth: 1,
          roundness: { type: 3 },
        },
        // X-axis
        {
          id: `${id}-xaxis`,
          type: "arrow",
          x,
          y: y + axisY,
          width: w,
          height: 0,
          points: [
            [0, 0],
            [w, 0],
          ],
          strokeColor: "#9aa0a6",
          strokeWidth: 1,
        },
        // Y-axis
        {
          id: `${id}-yaxis`,
          type: "arrow",
          x: x + axisX,
          y: y + h,
          width: 0,
          height: -h,
          points: [
            [0, 0],
            [0, -h],
          ],
          strokeColor: "#9aa0a6",
          strokeWidth: 1,
        },
        // Curve
        {
          id,
          type: "line",
          x: x + firstPx,
          y: y + firstPy,
          points: relPts,
          strokeColor: action.color || "#0b57d0",
          strokeWidth: 3,
        },
        // Caption
        {
          id: `${id}-cap`,
          type: "text",
          x,
          y: y + h + 6,
          text: action.label || `y = ${expr}  [${xMin}, ${xMax}]`,
          fontSize: 14,
          strokeColor: "#5f6368",
        },
      ],
    };
  }

  return { kind: "add", skeletons: [] };
}

/**
 * Produces a concise plain-text summary of the student's whiteboard elements
 * to send alongside the exported PNG image to the multimodal evaluator.
 */
export function summarizeScene(elements: readonly Record<string, unknown>[]): string {
  const active = elements.filter((e) => !e.isDeleted);
  if (active.length === 0) return "(empty whiteboard)";

  const texts: string[] = [];
  const counts: Record<string, number> = {};

  for (const el of active) {
    const type = String(el.type || "unknown");
    counts[type] = (counts[type] || 0) + 1;
    if (type === "text" && typeof el.text === "string" && el.text.trim()) {
      texts.push(el.text.trim());
    }
  }

  const shapeSummary = Object.entries(counts)
    .map(([k, v]) => `${v} ${k}`)
    .join(", ");

  return texts.length > 0
    ? `Elements: ${shapeSummary}. Text on board: ${texts.join(" | ").slice(0, 1500)}`
    : `Elements: ${shapeSummary} (handwritten/drawn strokes).`;
}
