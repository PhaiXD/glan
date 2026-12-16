import { FunctionCallingConfigMode, type Content, type FunctionCall, type Part } from "@google/genai";
import { generate, generateStream } from "@/lib/gemini/client";
import { ASK_CHECK_QUESTION_DECLARATION, WHITEBOARD_DRAW_DECLARATION } from "@/lib/gemini/tutorTools";
import { newId } from "@/lib/id";
import { evaluateStudentAnswer } from "./evaluator";
import { stripLeakedToolCalls } from "@/lib/math/normalize";
import {
  sealPayload,
  unsealPayload,
  type SealedCheckSecret,
  type SealedMasterySecret,
} from "./seal";
import {
  applyEvaluatorVerdict,
  detectAnswerLeak,
  getFrontierCheckpoint,
  type StoredCheckpointStatus,
} from "./state";
import type { TutorLanguage } from "@/lib/types";
import type { WhiteboardAction } from "@/components/workspace/WorkspaceContext";

export interface ClientCheckpointInput {
  id: string;
  idx: number;
  title: string;
  objective: string;
  keyPoints: string[];
  status: StoredCheckpointStatus;
  sealedMastery?: string;
}

export interface ClientCheckInput {
  id: string;
  checkpointId: string;
  purpose: "gate" | "testout" | "review";
  question: string;
  mode: "text" | "whiteboard";
  attempts: number;
  hintLevel: number;
  createdAt: number;
  sealedToken: string;
}

export interface StatelessTutorInput {
  language: TutorLanguage;
  text?: string;
  action?: "teach" | "hint" | "stuck" | "explain" | "testout" | "review" | "free";
  checkpointId?: string;
  activeCheckpointId: string | null;
  checkpoints: ClientCheckpointInput[];
  activeCheck: ClientCheckInput | null;
  sourceContext: string;
  history: { role: "user" | "tutor"; content: string }[];
  board?: { imageBase64: string; sceneSummary?: string };
}

export interface SealedPublicCheck {
  id: string;
  checkpointId: string;
  purpose: "gate" | "testout" | "review";
  question: string;
  mode: "text" | "whiteboard";
  status: "open" | "passed" | "closed";
  attempts: number;
  hintLevel: number;
  createdAt: number;
  sealedToken: string;
}

export type StatelessTutorEvent =
  | { type: "status"; phase: "evaluating" | "thinking" }
  | {
      type: "verdict";
      verdict: "pass" | "partial" | "fail";
      unlocked: boolean;
      checkpointId: string;
      nextCheckpointId: string | null;
      nextHintLevel: number;
      roadmapComplete: boolean;
      misconceptions: string[];
    }
  | { type: "delta"; text: string }
  | { type: "board"; actions: WhiteboardAction[] }
  | { type: "check"; check: SealedPublicCheck }
  | { type: "done"; activeCheckpointId: string | null; unlocked: boolean; fullText: string }
  | { type: "error"; message: string };

function langInstruction(lang: TutorLanguage): string {
  const mathAndToolRule =
    "Format math strictly with KaTeX ($...$ inline, $$...$$ block; escape set braces as \\{1, 2, 3\\}). NEVER write tool names or pseudo-code like ask_check_question(...) or whiteboard_draw(...) in your visible message—use native function calling only.";
  return lang === "th"
    ? `Respond in warm, natural Thai. Keep standard English technical/STEM terms in parentheses when helpful (e.g. กฎลูกโซ่ (Chain Rule)). ${mathAndToolRule}`
    : `Respond in clear, encouraging, concise English. ${mathAndToolRule}`;
}

function hintGuideline(level: number, lang: TutorLanguage): string {
  if (level <= 1) {
    return lang === "th"
      ? "Hint Level 1 (Nudge): Give a gentle conceptual nudge or remind them of the relevant rule, then ask a short guiding question. DO NOT reveal the final answer."
      : "Hint Level 1 (Nudge): Give a gentle conceptual nudge or point to the relevant principle, then ask one guiding question. NEVER give away the final answer.";
  }
  if (level === 2) {
    return lang === "th"
      ? "Hint Level 2 (Targeted Question): Break the problem down and ask the student to complete just the first intermediate step. DO NOT reveal the final answer."
      : "Hint Level 2 (Targeted Question): Break the problem down and ask the student for just the first intermediate step. NEVER give away the final answer.";
  }
  return lang === "th"
    ? "Hint Level 3 (Worked Sub-step / Parallel Example): Show a tiny similar example with DIFFERENT numbers/terms or walk through the setup step, then let the student solve the actual check question themselves. STILL NEVER reveal the exact final answer."
    : "Hint Level 3 (Worked Sub-step / Parallel Example): Show a mini parallel example with DIFFERENT values or walk through the setup, then let the student finish the actual check question themselves. STILL NEVER reveal the exact final answer.";
}

function safeFallbackHint(lang: TutorLanguage, level: number): string {
  if (lang === "th") {
    return level >= 2
      ? "ลองค่อย ๆ แยกโจทย์ออกเป็นขั้นเล็ก ๆ ดูนะ ขั้นแรกที่เราควรระบุหรือตั้งต้นจากข้อมูลที่มีคืออะไร?"
      : "ใกล้แล้วนะ! ลองทบทวนหลักการหลักของหัวข้อนี้แล้วอธิบายทีละขั้นดูว่าเราน่าจะเริ่มจากตรงไหน?";
  }
  return level >= 2
    ? "Let's break this into smaller steps. Looking at what we're given, what is the very first piece or relationship we should identify?"
    : "You're working through it! Let's step back to the core rule from this checkpoint—what's the first step you'd apply here?";
}

function parseBoardActions(args: Record<string, unknown> | undefined): WhiteboardAction[] {
  const raw = args?.actions;
  if (!Array.isArray(raw)) return [];
  const allowed = new Set([
    "clear",
    "text",
    "rect",
    "ellipse",
    "arrow",
    "line",
    "formula",
    "plot",
    "highlight",
    "erase",
  ]);
  return raw
    .filter(
      (a): a is Record<string, unknown> =>
        Boolean(a && typeof a === "object" && allowed.has(String((a as Record<string, unknown>).type))),
    )
    .map((a) => a as unknown as WhiteboardAction);
}

function unsealMastery(cp: ClientCheckpointInput | null): string {
  if (!cp) return "";
  if (cp.sealedMastery) {
    const dec = unsealPayload<SealedMasterySecret>(cp.sealedMastery);
    if (dec?.masteryCriteria) return dec.masteryCriteria;
  }
  return cp.objective;
}

function makeSealedCheck(opts: {
  checkpointId: string;
  purpose: "gate" | "testout" | "review";
  question: string;
  expectedAnswer: string;
  rubric: string;
  masteryCriteria: string;
  mode: "text" | "whiteboard";
}): SealedPublicCheck {
  const sealedToken = sealPayload<SealedCheckSecret>({
    checkpointId: opts.checkpointId,
    purpose: opts.purpose,
    question: opts.question,
    expectedAnswer: opts.expectedAnswer,
    rubric: opts.rubric,
    masteryCriteria: opts.masteryCriteria,
  });
  return {
    id: newId(),
    checkpointId: opts.checkpointId,
    purpose: opts.purpose,
    question: opts.question,
    mode: opts.mode,
    status: "open",
    attempts: 0,
    hintLevel: 0,
    createdAt: Date.now(),
    sealedToken,
  };
}

function buildHistory(history: { role: "user" | "tutor"; content: string }[]): Content[] {
  const turns: Content[] = [];
  for (const m of history.slice(-14)) {
    if (!m.content.trim()) continue;
    const role = m.role === "user" ? "user" : "model";
    const prev = turns[turns.length - 1];
    if (prev && prev.role === role) {
      prev.parts?.push({ text: m.content });
    } else {
      turns.push({ role, parts: [{ text: m.content }] });
    }
  }
  return turns;
}

export async function runStatelessTutorTurn(
  input: StatelessTutorInput,
  emit: (event: StatelessTutorEvent) => void,
): Promise<void> {
  const { language: lang, action, board, checkpoints, activeCheck, sourceContext } = input;
  const userText = (input.text || "").trim();

  const minimalCps = checkpoints.map((c) => ({ id: c.id, idx: c.idx, status: c.status }));
  const skippedTitles = checkpoints.filter((c) => c.status === "skipped").map((c) => c.title);
  const frontier = getFrontierCheckpoint(minimalCps);
  const resolvedCpId =
    input.checkpointId ||
    input.activeCheckpointId ||
    frontier?.id ||
    checkpoints[checkpoints.length - 1]?.id ||
    null;
  const activeCp = resolvedCpId ? checkpoints.find((c) => c.id === resolvedCpId) ?? null : null;

  // CASE 1: TEST-OUT on a locked checkpoint
  if (action === "testout" && activeCp) {
    emit({ type: "status", phase: "thinking" });
    const masteryCriteria = unsealMastery(activeCp);
    const sys = `You are GLAN, a Socratic AI tutor.
The student wants to TEST OUT of checkpoint "${activeCp.title}" without being taught first.
${langInstruction(lang)}
You MUST call \`ask_check_question\` with a rigorous, fair mastery check verifying the mastery criteria. Do not teach or hint yet.`;

    const { response } = await generate({
      tier: "fast",
      thinking: "low",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Checkpoint: ${activeCp.title}\nObjective: ${activeCp.objective}\nKey points: ${activeCp.keyPoints.join("; ")}\nMastery criteria: ${masteryCriteria}\n\nSource material:\n${sourceContext.slice(0, 24_000)}\n\nCreate a test-out check question now.`,
            },
          ],
        },
      ],
      config: {
        systemInstruction: sys,
        tools: [{ functionDeclarations: [ASK_CHECK_QUESTION_DECLARATION] }],
        toolConfig: {
          functionCallingConfig: {
            mode: FunctionCallingConfigMode.ANY,
            allowedFunctionNames: ["ask_check_question"],
          },
        },
      },
    });

    const fc = response.functionCalls?.find((c) => c.name === "ask_check_question");
    const args = (fc?.args || {}) as Record<string, unknown>;
    const check = makeSealedCheck({
      checkpointId: activeCp.id,
      purpose: "testout",
      question: String(args.question || activeCp.objective),
      expectedAnswer: String(args.expectedAnswer || masteryCriteria),
      rubric: String(args.rubric || masteryCriteria),
      masteryCriteria,
      mode: args.mode === "whiteboard" ? "whiteboard" : "text",
    });

    const intro =
      lang === "th"
        ? `ได้เลย! มาทดสอบความเข้าใจเรื่อง **${activeCp.title}** กัน ถ้าผ่านข้อนี้ได้ ระบบจะปลดล็อกขั้นนี้ให้ทันที:`
        : `Let's test out of **${activeCp.title}**! Pass this check and we'll mark it mastered right away:`;

    emit({ type: "delta", text: intro });
    emit({ type: "check", check });
    emit({ type: "done", activeCheckpointId: input.activeCheckpointId, unlocked: false, fullText: intro });
    return;
  }

  // CASE 2: OPEN CHECK + STUDENT ANSWER -> INDEPENDENT EVALUATOR
  const isHintOrHelp = action === "hint" || action === "stuck" || action === "explain";
  const isStudentSubmission = Boolean(userText || board?.imageBase64);
  const unsealedCheck = activeCheck ? unsealPayload<SealedCheckSecret>(activeCheck.sealedToken) : null;

  if (activeCheck && unsealedCheck && isStudentSubmission && !isHintOrHelp) {
    const checkCp = checkpoints.find((c) => c.id === activeCheck.checkpointId) ?? activeCp;
    if (!checkCp) {
      emit({ type: "error", message: "Checkpoint not found" });
      return;
    }

    emit({ type: "status", phase: "evaluating" });

    const evalRes = await evaluateStudentAnswer({
      language: lang,
      checkpointTitle: checkCp.title,
      checkpointObjective: checkCp.objective,
      masteryCriteria: unsealedCheck.masteryCriteria,
      question: unsealedCheck.question,
      expectedAnswer: unsealedCheck.expectedAnswer,
      rubric: unsealedCheck.rubric,
      studentText: userText,
      boardImageBase64: board?.imageBase64,
      boardSceneSummary: board?.sceneSummary,
    });

    const gate = applyEvaluatorVerdict({
      verdict: evalRes.verdict,
      checkpointId: checkCp.id,
      checkpoints: minimalCps,
      currentHintLevel: activeCheck.hintLevel,
    });

    emit({
      type: "verdict",
      verdict: evalRes.verdict,
      unlocked: gate.unlocked,
      checkpointId: checkCp.id,
      nextCheckpointId: gate.nextActiveCheckpointId,
      nextHintLevel: gate.nextHintLevel,
      roadmapComplete: gate.roadmapComplete,
      misconceptions: evalRes.misconceptions,
    });

    emit({ type: "status", phase: "thinking" });

    if (gate.unlocked) {
      const nextCp = gate.nextActiveCheckpointId
        ? checkpoints.find((c) => c.id === gate.nextActiveCheckpointId && c.id !== checkCp.id) ?? null
        : null;

      const passSys = `You are GLAN, a warm Socratic AI tutor.
${langInstruction(lang)}
The independent grader confirmed the student PASSED checkpoint "${checkCp.title}"!
1. Briefly praise WHAT was right in the student's reasoning (1-2 sentences).
${
  nextCp
    ? `2. Smoothly transition to the next checkpoint: "${nextCp.title}" (Objective: ${nextCp.objective}). Give a crisp, bite-sized visual explanation of ONE core idea for this new checkpoint (use \`whiteboard_draw\` if a diagram or formula helps), and finish by calling \`ask_check_question\` to test understanding of "${nextCp.title}".`
    : `2. Congratulate them warmly on completing the entire Learning Roadmap! Offer to review any skipped steps, take a quiz, or practice flashcards.`
}
${skippedTitles.length > 0 ? `Note: the student previously skipped: ${skippedTitles.join(", ")}. Mention briefly if directly relevant.` : ""}`;

      await runModelTurn({
        lang,
        checkpoint: nextCp,
        systemInstruction: passSys,
        contents: [
          ...buildHistory(input.history).slice(-8),
          {
            role: "user",
            parts: [
              {
                text: `Student's passing answer: ${userText || "(submitted via whiteboard)"}\nGrader note: ${evalRes.feedbackForTutor}${nextCp ? `\n\nSource material:\n${sourceContext.slice(0, 24_000)}` : ""}`,
              },
            ],
          },
        ],
        allowCheckTool: Boolean(nextCp),
        allowBoardTool: true,
        leakGuardAnswer: null,
        hintLevel: 0,
        nextActiveCheckpointId: gate.nextActiveCheckpointId,
        unlocked: true,
        emit,
      });
      return;
    }

    // PARTIAL or FAIL -> REMEDIATE with graduated hint + leak guard
    const remSys = `You are GLAN, a patient Socratic AI tutor.
${langInstruction(lang)}
The student attempted the check question for "${checkCp.title}", and the independent grader returned: ${evalRes.verdict.toUpperCase()}.
Private grader notes (DO NOT quote directly): ${evalRes.feedbackForTutor}
Detected gaps: ${evalRes.misconceptions.join("; ") || "Needs clearer reasoning"}

${hintGuideline(gate.nextHintLevel, lang)}

CRITICAL RULES:
- Acknowledge any part the student got right, then guide them toward fixing ONE misconception.
- You may use \`whiteboard_draw\` to illustrate a hint or parallel visual (WITHOUT writing the final answer on the board!).
- NEVER reveal the final answer ("${unsealedCheck.expectedAnswer}" must NEVER appear in your reply or board drawings).
- Keep your response concise (3-5 sentences) and end with a guiding question so the student tries again.`;

    const userParts: Part[] = [
      {
        text: `Check question: ${unsealedCheck.question}\nStudent's attempt: ${userText || "(drawn on whiteboard)"}${board?.sceneSummary ? `\nBoard summary: ${board.sceneSummary}` : ""}`,
      },
    ];
    if (board?.imageBase64) {
      userParts.push({
        inlineData: { mimeType: "image/png", data: board.imageBase64.replace(/^data:image\/\w+;base64,/, "") },
      });
    }

    await runModelTurn({
      lang,
      checkpoint: checkCp,
      systemInstruction: remSys,
      contents: [{ role: "user", parts: userParts }],
      allowCheckTool: false,
      allowBoardTool: true,
      leakGuardAnswer: unsealedCheck.expectedAnswer,
      hintLevel: gate.nextHintLevel,
      nextActiveCheckpointId: input.activeCheckpointId,
      unlocked: false,
      emit,
    });
    return;
  }

  // CASE 3: OPEN CHECK + HINT / STUCK / EXPLAIN
  if (activeCheck && unsealedCheck && isHintOrHelp) {
    emit({ type: "status", phase: "thinking" });
    const nextHint = Math.min(3, activeCheck.hintLevel + 1);
    const checkCp = checkpoints.find((c) => c.id === activeCheck.checkpointId) ?? activeCp;

    const sys = `You are GLAN, a warm Socratic AI tutor.
${langInstruction(lang)}
The student clicked "${action}" while working on this active check question:
"${unsealedCheck.question}"
Checkpoint: ${checkCp?.title || ""}

${hintGuideline(nextHint, lang)}

CRITICAL RULES:
- ${action === "explain" ? "Use a fresh analogy, visual diagram (via whiteboard_draw), or everyday example." : "Give a calm, encouraging Socratic scaffold."}
- NEVER reveal the final answer ("${unsealedCheck.expectedAnswer}" must NOT appear in text or whiteboard).
- Keep it short and end with a gentle prompt for the student to try.`;

    await runModelTurn({
      lang,
      checkpoint: checkCp,
      systemInstruction: sys,
      contents: [
        ...buildHistory(input.history).slice(-6),
        {
          role: "user",
          parts: [
            {
              text: `Relevant source context:\n${sourceContext.slice(0, 20_000)}\n\nPlease help me (${action}) without giving away the final answer.`,
            },
          ],
        },
      ],
      allowCheckTool: false,
      allowBoardTool: true,
      leakGuardAnswer: unsealedCheck.expectedAnswer,
      hintLevel: nextHint,
      nextActiveCheckpointId: input.activeCheckpointId,
      unlocked: false,
      emit,
    });
    return;
  }

  // CASE 4: TEACH MODE OR FREE CHAT
  emit({ type: "status", phase: "thinking" });

  if (!activeCp || action === "free") {
    const freeSys = `You are GLAN, a Socratic AI study tutor.
${langInstruction(lang)}
The student does not have a structured roadmap yet (free study mode).
- Ground your answers in their uploaded study sources below when available.
- Teach clearly in small steps, use \`whiteboard_draw\` when diagrams/formulas help, and ask brief check-in questions.
\nStudy sources:\n${sourceContext.slice(0, 24_000) || "(No sources uploaded yet.)"}`;

    const parts: Part[] = [{ text: userText || (lang === "th" ? "สวัสดี ช่วยเริ่มเรียนหน่อย" : "Hi! Help me get started.") }];
    if (board?.imageBase64) {
      parts.push({
        inlineData: { mimeType: "image/png", data: board.imageBase64.replace(/^data:image\/\w+;base64,/, "") },
      });
    }

    await runModelTurn({
      lang,
      checkpoint: null,
      systemInstruction: freeSys,
      contents: [...buildHistory(input.history).slice(-10), { role: "user", parts }],
      allowCheckTool: false,
      allowBoardTool: true,
      leakGuardAnswer: null,
      hintLevel: 0,
      nextActiveCheckpointId: input.activeCheckpointId,
      unlocked: false,
      emit,
    });
    return;
  }

  const masteryCriteria = unsealMastery(activeCp);
  const isReview = action === "review" || activeCp.status === "mastered";
  const teachSys = `You are GLAN, a world-class Socratic AI tutor (like Astra AI).
${langInstruction(lang)}

CURRENT CHECKPOINT (${activeCp.idx + 1}/${checkpoints.length}): "${activeCp.title}"
OBJECTIVE: ${activeCp.objective}
KEY POINTS: ${activeCp.keyPoints.join(" | ")}
HIDDEN MASTERY CRITERIA (use to design the check; do not print verbatim): ${masteryCriteria}
${skippedTitles.length > 0 ? `SKIPPED EARLIER STEPS (unverified): ${skippedTitles.join(", ")} — weave in a brief refresher if needed.` : ""}

HOW TO TEACH:
1. Teach ONE small, crystal-clear concept at a time — concise, intuitive, zero walls of text.
2. Whenever a visual diagram, formula breakdown, step flow, or curve helps understanding, call \`whiteboard_draw\`.
3. ${
    isReview
      ? "The student is reviewing a mastered checkpoint. Recap briefly and offer a quick practice check via `ask_check_question`."
      : "End your explanation by calling `ask_check_question` so the student MUST actively recall, solve, or draw on the whiteboard before advancing."
  }
4. Use mode="whiteboard" in \`ask_check_question\` when sketching a diagram, labeling a graph, or writing out a math derivation is the best way to prove understanding; otherwise use mode="text".

SOURCE MATERIAL:
${sourceContext.slice(0, 26_000)}`;

  const promptText =
    userText ||
    (isReview
      ? lang === "th"
        ? `ช่วยทบทวนหัวข้อ "${activeCp.title}" สั้น ๆ แล้วทดสอบฉันหน่อย`
        : `Let's quickly review "${activeCp.title}" and test my recall.`
      : lang === "th"
        ? `ช่วยสอนหัวข้อ "${activeCp.title}" ทีละขั้นเลย`
        : `Teach me "${activeCp.title}" step by step.`);

  const userParts: Part[] = [{ text: promptText }];
  if (board?.imageBase64) {
    userParts.push({
      inlineData: { mimeType: "image/png", data: board.imageBase64.replace(/^data:image\/\w+;base64,/, "") },
    });
  }

  await runModelTurn({
    lang,
    checkpoint: activeCp,
    systemInstruction: teachSys,
    contents: [...buildHistory(input.history).slice(-10), { role: "user", parts: userParts }],
    allowCheckTool: true,
    allowBoardTool: true,
    leakGuardAnswer: null,
    hintLevel: 0,
    nextActiveCheckpointId: activeCp.id,
    unlocked: false,
    emit,
  });
}

async function runModelTurn(opts: {
  lang: TutorLanguage;
  checkpoint: ClientCheckpointInput | null;
  systemInstruction: string;
  contents: Content[];
  allowCheckTool: boolean;
  allowBoardTool: boolean;
  leakGuardAnswer: string | null;
  hintLevel: number;
  nextActiveCheckpointId: string | null;
  unlocked: boolean;
  emit: (event: StatelessTutorEvent) => void;
}) {
  const declarations = [];
  if (opts.allowBoardTool) declarations.push(WHITEBOARD_DRAW_DECLARATION);
  if (opts.allowCheckTool) declarations.push(ASK_CHECK_QUESTION_DECLARATION);

  const tools = declarations.length > 0 ? [{ functionDeclarations: declarations }] : undefined;
  const shouldBuffer = Boolean(opts.leakGuardAnswer);

  let fullText = "";
  let drewBoard = false;
  let createdCheck: SealedPublicCheck | null = null;
  const collectedCalls: FunctionCall[] = [];

  const stream = generateStream({
    tier: "fast",
    thinking: "low",
    contents: opts.contents,
    config: { systemInstruction: opts.systemInstruction, tools },
  });

  for await (const { chunk } of stream) {
    const piece = chunk.text;
    if (piece) {
      fullText += piece;
      if (!shouldBuffer) opts.emit({ type: "delta", text: piece });
    }
    if (chunk.functionCalls?.length) collectedCalls.push(...chunk.functionCalls);
  }

  for (const fc of collectedCalls) {
    const args = (fc.args || {}) as Record<string, unknown>;
    if (fc.name === "whiteboard_draw") {
      const actions = parseBoardActions(args);
      const safeActions = opts.leakGuardAnswer
        ? actions.filter(
            (a) =>
              !detectAnswerLeak(String(a.text || ""), opts.leakGuardAnswer!) &&
              !detectAnswerLeak(String(a.latex || ""), opts.leakGuardAnswer!),
          )
        : actions;
      if (safeActions.length > 0) {
        drewBoard = true;
        opts.emit({ type: "board", actions: safeActions });
      }
    } else if (fc.name === "ask_check_question" && opts.checkpoint && opts.allowCheckTool) {
      const question = String(args.question || "").trim();
      const expectedAnswer = String(args.expectedAnswer || "").trim();
      const rubric = String(args.rubric || "").trim();
      const mode = args.mode === "whiteboard" ? "whiteboard" : "text";
      if (question && expectedAnswer) {
        createdCheck = makeSealedCheck({
          checkpointId: opts.checkpoint.id,
          purpose: "gate",
          question,
          expectedAnswer,
          rubric: rubric || expectedAnswer,
          masteryCriteria: unsealMastery(opts.checkpoint),
          mode,
        });
      }
    }
  }

  fullText = stripLeakedToolCalls(fullText);

  if (!fullText.trim() && drewBoard) {
    const { response } = await generate({
      tier: "fast",
      thinking: "minimal",
      contents: [
        ...opts.contents,
        { role: "model", parts: [{ text: "(Drew visual diagram on the whiteboard.)" }] },
        {
          role: "user",
          parts: [
            {
              text:
                opts.lang === "th"
                  ? "อธิบายสิ่งที่วาดบนไวท์บอร์ดสั้น ๆ เพื่อสอนแนวคิดหลักนี้"
                  : "Briefly explain what you drew on the whiteboard to teach this concept.",
            },
          ],
        },
      ],
      config: { systemInstruction: opts.systemInstruction },
    });
    fullText = (response.text || "").trim();
    if (!shouldBuffer && fullText) opts.emit({ type: "delta", text: fullText });
  }

  // Guarantee active-recall gatekeeping on every TEACH turn
  if (opts.allowCheckTool && opts.checkpoint && !createdCheck) {
    const { response } = await generate({
      tier: "fast",
      thinking: "low",
      contents: [
        ...opts.contents,
        { role: "model", parts: [{ text: fullText || "(Explained concept on the whiteboard.)" }] },
        {
          role: "user",
          parts: [
            {
              text:
                opts.lang === "th"
                  ? "เรียก ask_check_question เพื่อสร้างคำถามทดสอบความเข้าใจ (หรือโจทย์บนไวท์บอร์ด) จากสิ่งที่เพิ่งสอน"
                  : "Call ask_check_question now with one focused active-recall check question (or whiteboard task) testing what you just taught.",
            },
          ],
        },
      ],
      config: {
        systemInstruction: opts.systemInstruction,
        tools: [{ functionDeclarations: [ASK_CHECK_QUESTION_DECLARATION] }],
        toolConfig: {
          functionCallingConfig: {
            mode: FunctionCallingConfigMode.ANY,
            allowedFunctionNames: ["ask_check_question"],
          },
        },
      },
    });
    const followCheck = response.functionCalls?.find((c) => c.name === "ask_check_question");
    if (followCheck) {
      const args = (followCheck.args || {}) as Record<string, unknown>;
      const question = String(args.question || "").trim();
      const expectedAnswer = String(args.expectedAnswer || "").trim();
      const rubric = String(args.rubric || "").trim();
      const mode = args.mode === "whiteboard" ? "whiteboard" : "text";
      if (question && expectedAnswer) {
        createdCheck = makeSealedCheck({
          checkpointId: opts.checkpoint.id,
          purpose: "gate",
          question,
          expectedAnswer,
          rubric: rubric || expectedAnswer,
          masteryCriteria: unsealMastery(opts.checkpoint),
          mode,
        });
      }
    }
  }

  fullText = stripLeakedToolCalls(fullText);

  if (shouldBuffer && opts.leakGuardAnswer) {
    if (detectAnswerLeak(fullText, opts.leakGuardAnswer) || !fullText.trim()) {
      fullText = safeFallbackHint(opts.lang, opts.hintLevel);
    }
    opts.emit({ type: "delta", text: fullText });
  } else if (!fullText.trim() && createdCheck) {
    fullText =
      opts.lang === "th"
        ? "ลองเช็กความเข้าใจด้วยคำถามนี้ดูนะ:"
        : "Let's check your understanding with this question:";
    opts.emit({ type: "delta", text: fullText });
  }

  if (createdCheck) opts.emit({ type: "check", check: createdCheck });
  opts.emit({
    type: "done",
    activeCheckpointId: opts.nextActiveCheckpointId,
    unlocked: opts.unlocked,
    fullText,
  });
}
