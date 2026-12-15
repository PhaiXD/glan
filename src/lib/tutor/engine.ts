import { FunctionCallingConfigMode, type Content, type FunctionCall, type Part } from "@google/genai";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/id";
import { generate, generateStream } from "@/lib/gemini/client";
import { ASK_CHECK_QUESTION_DECLARATION, WHITEBOARD_DRAW_DECLARATION } from "@/lib/gemini/tutorTools";
import { evaluateStudentAnswer } from "./evaluator";
import {
  applyEvaluatorVerdict,
  detectAnswerLeak,
  getFrontierCheckpoint,
  type StoredCheckpointStatus,
} from "./state";
import type { PublicCheck, TutorLanguage } from "@/lib/types";
import type { WhiteboardAction } from "@/components/workspace/WorkspaceContext";

export interface TutorTurnInput {
  notebookId: string;
  text?: string;
  action?: "teach" | "hint" | "stuck" | "explain" | "testout" | "review" | "free";
  checkpointId?: string;
  board?: {
    imageBase64: string;
    sceneSummary?: string;
  };
}

export type TutorEvent =
  | { type: "status"; phase: "evaluating" | "thinking" }
  | {
      type: "verdict";
      verdict: "pass" | "partial" | "fail";
      unlocked: boolean;
      nextCheckpointId: string | null;
      roadmapComplete: boolean;
      misconceptions: string[];
    }
  | { type: "delta"; text: string }
  | { type: "board"; actions: WhiteboardAction[] }
  | { type: "check"; check: PublicCheck }
  | { type: "done"; messageId: string; activeCheckpointId: string | null; unlocked: boolean }
  | { type: "error"; message: string };

function langInstruction(lang: TutorLanguage): string {
  return lang === "th"
    ? "Respond in warm, natural Thai. Keep standard English technical/STEM terms in parentheses when helpful (e.g. กฎลูกโซ่ (Chain Rule)). Use $...$ and $$...$$ for math."
    : "Respond in clear, encouraging, concise English. Use $...$ and $$...$$ for math.";
}

function hintGuideline(level: number, lang: TutorLanguage): string {
  if (level <= 1) {
    return lang === "th"
      ? "Hint Level 1 (Nudge): Give a gentle conceptual nudge or remind them of the relevant definition/rule, then ask a short guiding question. DO NOT reveal the final answer."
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
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === "object" && allowed.has(String((a as Record<string, unknown>).type))))
    .map((a) => a as unknown as WhiteboardAction);
}

/**
 * Runs a single tutor turn, yielding SSE events.
 * All gatekeeping transitions happen strictly on the server inside this function.
 */
export async function runTutorTurn(
  input: TutorTurnInput,
  emit: (event: TutorEvent) => void,
): Promise<void> {
  const db = await getDb();
  const { notebookId, action, board } = input;
  const userText = (input.text || "").trim();

  const [nb] = await db.select().from(schema.notebooks).where(eq(schema.notebooks.id, notebookId));
  if (!nb) {
    emit({ type: "error", message: "Notebook not found" });
    return;
  }
  const lang: TutorLanguage = nb.language === "th" ? "th" : "en";

  const [cpRows, recentMsgs, openChecks, allSections] = await Promise.all([
    db.select().from(schema.checkpoints).where(eq(schema.checkpoints.notebookId, notebookId)).orderBy(asc(schema.checkpoints.idx)),
    db.select().from(schema.messages).where(eq(schema.messages.notebookId, notebookId)).orderBy(desc(schema.messages.createdAt)).limit(16),
    db
      .select()
      .from(schema.checks)
      .where(and(eq(schema.checks.notebookId, notebookId), eq(schema.checks.status, "open")))
      .orderBy(desc(schema.checks.createdAt))
      .limit(1),
    db.select().from(schema.sourceSections).where(eq(schema.sourceSections.notebookId, notebookId)).orderBy(asc(schema.sourceSections.idx)),
  ]);

  const history = [...recentMsgs].reverse();
  const minimalCps = cpRows.map((c) => ({
    id: c.id,
    idx: c.idx,
    status: c.status as StoredCheckpointStatus,
  }));
  const skippedTitles = cpRows.filter((c) => c.status === "skipped").map((c) => c.title);

  // Resolve target checkpoint
  const frontier = getFrontierCheckpoint(minimalCps);
  const resolvedCpId =
    input.checkpointId ||
    nb.activeCheckpointId ||
    frontier?.id ||
    cpRows[cpRows.length - 1]?.id ||
    null;

  const activeCp = resolvedCpId ? cpRows.find((c) => c.id === resolvedCpId) ?? null : null;
  const openCheck = openChecks[0] ?? null;

  // Save the user's visible turn if they sent text or a whiteboard submission (and not a pure system trigger)
  const isStudentSubmission = Boolean(userText || board?.imageBase64);
  if (isStudentSubmission) {
    await db.insert(schema.messages).values({
      id: newId(),
      notebookId,
      checkpointId: activeCp?.id ?? null,
      role: "user",
      kind: "text",
      content:
        userText ||
        (lang === "th" ? "ส่งคำตอบจากไวท์บอร์ดแล้ว" : "Submitted my answer on the whiteboard."),
      meta: board?.imageBase64 ? { hasBoard: true, boardSummary: board.sceneSummary || "" } : null,
      createdAt: Date.now(),
    });
  } else if (action === "hint" || action === "stuck" || action === "explain") {
    const quickLabel: Record<string, Record<TutorLanguage, string>> = {
      hint: { en: "Can I get a hint?", th: "ขอคำใบ้หน่อยได้ไหม?" },
      stuck: { en: "I'm stuck — can you help me think through this?", th: "ฉันติดอยู่ ช่วยไกด์วิธีคิดหน่อยได้ไหม?" },
      explain: { en: "Can you explain this in a different way?", th: "ช่วยอธิบายเรื่องนี้ในอีกมุมหนึ่งได้ไหม?" },
    };
    await db.insert(schema.messages).values({
      id: newId(),
      notebookId,
      checkpointId: activeCp?.id ?? null,
      role: "user",
      kind: "text",
      content: quickLabel[action][lang],
      meta: { quickAction: action },
      createdAt: Date.now(),
    });
  }

  // Helper to fetch source context for a checkpoint (or whole notebook in free chat)
  function getSourceContext(cp: typeof activeCp): string {
    const wantedIds = cp && Array.isArray(cp.sectionIds) && cp.sectionIds.length > 0 ? new Set(cp.sectionIds) : null;
    const picked = wantedIds ? allSections.filter((s) => wantedIds.has(s.id)) : allSections;
    const list = picked.length > 0 ? picked : allSections;
    return list
      .map((s) => `### ${s.title}\n${s.content.slice(0, 4500)}`)
      .join("\n\n")
      .slice(0, 32_000);
  }

  // Helper to build recent conversation turns for Gemini
  function buildHistoryContents(): Content[] {
    const turns: Content[] = [];
    for (const m of history) {
      if (m.role === "system") continue;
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

  // -------------------------------------------------------------------------
  // CASE 1: TEST-OUT on a locked checkpoint (directly ask a check question)
  // -------------------------------------------------------------------------
  if (action === "testout" && activeCp) {
    emit({ type: "status", phase: "thinking" });

    // Close any previous open check so the test-out check is the active one
    if (openCheck) {
      await db.update(schema.checks).set({ status: "closed" }).where(eq(schema.checks.id, openCheck.id));
    }

    const sys = `You are GLAN, a Socratic AI tutor.
The student wants to TEST OUT of checkpoint "${activeCp.title}" without being taught first.
${langInstruction(lang)}
You MUST call the tool \`ask_check_question\` with a rigorous, fair mastery check that verifies the checkpoint's mastery criteria. Do not teach or hint yet.`;

    const { response } = await generate({
      tier: "fast",
      thinking: "low",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Checkpoint: ${activeCp.title}\nObjective: ${activeCp.objective}\nKey points: ${(activeCp.keyPoints || []).join("; ")}\nMastery criteria: ${activeCp.masteryCriteria}\n\nRelevant source material:\n${getSourceContext(activeCp)}\n\nCreate a test-out check question now.`,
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
    const question = String(args.question || activeCp.objective);
    const expectedAnswer = String(args.expectedAnswer || activeCp.masteryCriteria);
    const rubric = String(args.rubric || activeCp.masteryCriteria);
    const mode = args.mode === "whiteboard" ? "whiteboard" : "text";

    const checkId = newId();
    const now = Date.now();
    await db.insert(schema.checks).values({
      id: checkId,
      notebookId,
      checkpointId: activeCp.id,
      purpose: "testout",
      question,
      expectedAnswer,
      rubric,
      mode,
      status: "open",
      attempts: 0,
      hintLevel: 0,
      createdAt: now,
    });

    const publicCheck: PublicCheck = {
      id: checkId,
      checkpointId: activeCp.id,
      purpose: "testout",
      question,
      mode,
      status: "open",
      attempts: 0,
      hintLevel: 0,
      createdAt: now,
    };

    const intro =
      lang === "th"
        ? `ได้เลย! มาทดสอบความเข้าใจเรื่อง **${activeCp.title}** กัน ถ้าผ่านข้อนี้ได้ ระบบจะปลดล็อกขั้นนี้ให้ทันที:`
        : `Let's test out of **${activeCp.title}**! Pass this check and we'll mark it mastered right away:`;

    const msgId = newId();
    await db.insert(schema.messages).values({
      id: msgId,
      notebookId,
      checkpointId: activeCp.id,
      role: "tutor",
      kind: "text",
      content: intro,
      meta: { checkId },
      createdAt: now,
    });

    emit({ type: "delta", text: intro });
    emit({ type: "check", check: publicCheck });
    emit({ type: "done", messageId: msgId, activeCheckpointId: nb.activeCheckpointId, unlocked: false });
    return;
  }

  // -------------------------------------------------------------------------
  // CASE 2: OPEN CHECK + STUDENT ANSWER -> INDEPENDENT SERVER EVALUATOR!
  // -------------------------------------------------------------------------
  const isHintOrHelp = action === "hint" || action === "stuck" || action === "explain";
  if (openCheck && isStudentSubmission && !isHintOrHelp) {
    const checkCp = cpRows.find((c) => c.id === openCheck.checkpointId) ?? activeCp;
    if (!checkCp) {
      emit({ type: "error", message: "Checkpoint for open check not found" });
      return;
    }

    emit({ type: "status", phase: "evaluating" });

    const evalRes = await evaluateStudentAnswer({
      language: lang,
      checkpointTitle: checkCp.title,
      checkpointObjective: checkCp.objective,
      masteryCriteria: checkCp.masteryCriteria,
      question: openCheck.question,
      expectedAnswer: openCheck.expectedAnswer,
      rubric: openCheck.rubric,
      studentText: userText,
      boardImageBase64: board?.imageBase64,
      boardSceneSummary: board?.sceneSummary,
    });

    // SERVER-ENFORCED GATEKEEPING DECISION
    const gate = applyEvaluatorVerdict({
      verdict: evalRes.verdict,
      checkpointId: checkCp.id,
      checkpoints: minimalCps,
      currentHintLevel: openCheck.hintLevel,
    });

    await db
      .update(schema.checks)
      .set({
        attempts: openCheck.attempts + 1,
        hintLevel: gate.nextHintLevel,
        status: gate.unlocked ? "passed" : "open",
      })
      .where(eq(schema.checks.id, openCheck.id));

    await db
      .update(schema.checkpoints)
      .set({
        attempts: checkCp.attempts + 1,
        status: gate.newStatus,
        masteredAt: gate.unlocked ? Date.now() : checkCp.masteredAt,
      })
      .where(eq(schema.checkpoints.id, checkCp.id));

    if (gate.unlocked) {
      await db
        .update(schema.notebooks)
        .set({ activeCheckpointId: gate.nextActiveCheckpointId, updatedAt: Date.now() })
        .where(eq(schema.notebooks.id, notebookId));
    }

    // Store verdict banner message
    await db.insert(schema.messages).values({
      id: newId(),
      notebookId,
      checkpointId: checkCp.id,
      role: "system",
      kind: "verdict",
      content: evalRes.verdict,
      meta: {
        verdict: evalRes.verdict,
        unlocked: gate.unlocked,
        misconceptions: evalRes.misconceptions,
        checkpointTitle: checkCp.title,
      },
      createdAt: Date.now(),
    });

    emit({
      type: "verdict",
      verdict: evalRes.verdict,
      unlocked: gate.unlocked,
      nextCheckpointId: gate.nextActiveCheckpointId,
      roadmapComplete: gate.roadmapComplete,
      misconceptions: evalRes.misconceptions,
    });

    emit({ type: "status", phase: "thinking" });

    if (gate.unlocked) {
      // PASS: Tutor celebrates briefly and introduces the next checkpoint (if any)
      const nextCp = gate.nextActiveCheckpointId
        ? cpRows.find((c) => c.id === gate.nextActiveCheckpointId && c.id !== checkCp.id) ?? null
        : null;

      const passSys = `You are GLAN, a warm Socratic AI tutor.
${langInstruction(lang)}
The independent grader confirmed the student PASSED checkpoint "${checkCp.title}"!
1. Briefly praise WHAT was right in the student's reasoning (1-2 sentences).
${
  nextCp
    ? `2. Smoothly transition to the next checkpoint: "${nextCp.title}" (Objective: ${nextCp.objective}). Give a crisp, bite-sized visual explanation of ONE core idea for this new checkpoint (use \`whiteboard_draw\` if a diagram or formula makes it clearer), and finish by calling \`ask_check_question\` to test understanding of "${nextCp.title}".`
    : `2. Congratulate them warmly on completing the entire Learning Roadmap! Offer to review any skipped steps, generate a quiz, or practice flashcards.`
}
${skippedTitles.length > 0 ? `Note: the student previously skipped: ${skippedTitles.join(", ")}. Mention briefly if directly relevant.` : ""}`;

      const nextContext = nextCp ? `\n\nNext checkpoint source material:\n${getSourceContext(nextCp)}` : "";
      const userParts: Part[] = [
        {
          text: `Student's passing answer: ${userText || "(submitted via whiteboard)"}\nGrader note: ${evalRes.feedbackForTutor}${nextContext}`,
        },
      ];

      await runTutorModelTurn({
        notebookId,
        checkpointId: nextCp?.id ?? checkCp.id,
        systemInstruction: passSys,
        contents: [...buildHistoryContents().slice(-8), { role: "user", parts: userParts }],
        allowCheckTool: Boolean(nextCp),
        allowBoardTool: true,
        leakGuardAnswer: null,
        lang,
        hintLevel: 0,
        nextActiveCheckpointId: gate.nextActiveCheckpointId,
        unlocked: true,
        emit,
      });
      return;
    }

    // PARTIAL or FAIL: REMEDIATE with graduated Socratic hint + STRICT LEAK GUARD!
    const remSys = `You are GLAN, a patient Socratic AI tutor.
${langInstruction(lang)}
The student attempted the check question for "${checkCp.title}", and the independent grader returned: ${evalRes.verdict.toUpperCase()}.
Private grader notes (DO NOT quote directly): ${evalRes.feedbackForTutor}
Detected gaps: ${evalRes.misconceptions.join("; ") || "Needs clearer reasoning"}

${hintGuideline(gate.nextHintLevel, lang)}

CRITICAL RULES:
- Acknowledge any part the student got right, then guide them toward fixing ONE misconception.
- You may use \`whiteboard_draw\` to illustrate a hint or parallel visual (WITHOUT writing the final answer on the board!).
- NEVER reveal the final answer ("${openCheck.expectedAnswer}" must NEVER appear in your reply or board drawings).
- Keep your response concise (3-5 sentences) and end with a guiding question so the student tries again.`;

    const userParts: Part[] = [
      {
        text: `Check question: ${openCheck.question}\nStudent's attempt: ${userText || "(drawn on whiteboard)"}${board?.sceneSummary ? `\nBoard summary: ${board.sceneSummary}` : ""}`,
      },
    ];
    if (board?.imageBase64) {
      userParts.push({
        inlineData: { mimeType: "image/png", data: board.imageBase64.replace(/^data:image\/\w+;base64,/, "") },
      });
    }

    await runTutorModelTurn({
      notebookId,
      checkpointId: checkCp.id,
      systemInstruction: remSys,
      contents: [{ role: "user", parts: userParts }],
      allowCheckTool: false,
      allowBoardTool: true,
      leakGuardAnswer: openCheck.expectedAnswer,
      lang,
      hintLevel: gate.nextHintLevel,
      nextActiveCheckpointId: nb.activeCheckpointId,
      unlocked: false,
      emit,
    });
    return;
  }

  // -------------------------------------------------------------------------
  // CASE 3: OPEN CHECK + HINT / STUCK / EXPLAIN DIFFERENTLY
  // -------------------------------------------------------------------------
  if (openCheck && isHintOrHelp) {
    emit({ type: "status", phase: "thinking" });
    const nextHint = Math.min(3, openCheck.hintLevel + 1);
    await db.update(schema.checks).set({ hintLevel: nextHint }).where(eq(schema.checks.id, openCheck.id));

    const checkCp = cpRows.find((c) => c.id === openCheck.checkpointId) ?? activeCp;
    const sys = `You are GLAN, a warm Socratic AI tutor.
${langInstruction(lang)}
The student clicked "${action}" while working on this active check question:
"${openCheck.question}"
Checkpoint: ${checkCp?.title || ""}

${hintGuideline(nextHint, lang)}

CRITICAL RULES:
- ${action === "explain" ? "Use a fresh analogy, visual diagram (via whiteboard_draw), or everyday example." : "Give a calm, encouraging Socratic scaffold."}
- NEVER reveal the final answer ("${openCheck.expectedAnswer}" must NOT appear in text or whiteboard).
- Keep it short and end with a gentle prompt for the student to try.`;

    await runTutorModelTurn({
      notebookId,
      checkpointId: checkCp?.id ?? null,
      systemInstruction: sys,
      contents: [
        ...buildHistoryContents().slice(-6),
        {
          role: "user",
          parts: [{ text: `Relevant source context:\n${getSourceContext(checkCp)}\n\nPlease help me (${action}) without giving away the final answer.` }],
        },
      ],
      allowCheckTool: false,
      allowBoardTool: true,
      leakGuardAnswer: openCheck.expectedAnswer,
      lang,
      hintLevel: nextHint,
      nextActiveCheckpointId: nb.activeCheckpointId,
      unlocked: false,
      emit,
    });
    return;
  }

  // -------------------------------------------------------------------------
  // CASE 4: TEACH MODE (active checkpoint, no open check) OR FREE CHAT
  // -------------------------------------------------------------------------
  emit({ type: "status", phase: "thinking" });

  if (!activeCp || action === "free") {
    const freeSys = `You are GLAN, a Socratic AI study tutor.
${langInstruction(lang)}
The student does not have a structured roadmap yet (free study mode).
- Ground your answers in their uploaded study sources below when available.
- Teach clearly in small steps, use \`whiteboard_draw\` when diagrams/formulas help, and ask brief check-in questions to keep them actively thinking.
\nStudy sources:\n${getSourceContext(null) || "(No sources uploaded yet.)"}`;

    const parts: Part[] = [{ text: userText || (lang === "th" ? "สวัสดี ช่วยเริ่มเรียนหน่อย" : "Hi! Help me get started.") }];
    if (board?.imageBase64) {
      parts.push({
        inlineData: { mimeType: "image/png", data: board.imageBase64.replace(/^data:image\/\w+;base64,/, "") },
      });
    }

    await runTutorModelTurn({
      notebookId,
      checkpointId: null,
      systemInstruction: freeSys,
      contents: [...buildHistoryContents().slice(-10), { role: "user", parts }],
      allowCheckTool: false,
      allowBoardTool: true,
      leakGuardAnswer: null,
      lang,
      hintLevel: 0,
      nextActiveCheckpointId: nb.activeCheckpointId,
      unlocked: false,
      emit,
    });
    return;
  }

  // Structured TEACH mode for activeCp
  const isReview = action === "review" || activeCp.status === "mastered";
  const teachSys = `You are GLAN, a world-class Socratic AI tutor (like Astra AI).
${langInstruction(lang)}

CURRENT CHECKPOINT (${activeCp.idx + 1}/${cpRows.length}): "${activeCp.title}"
OBJECTIVE: ${activeCp.objective}
KEY POINTS: ${(activeCp.keyPoints || []).join(" | ")}
HIDDEN MASTERY CRITERIA (use this to design the check question; do not print it verbatim): ${activeCp.masteryCriteria}
${skippedTitles.length > 0 ? `SKIPPED EARLIER STEPS (unverified): ${skippedTitles.join(", ")} — weave in a brief refresher if this step depends on them.` : ""}

HOW TO TEACH:
1. Teach ONE small, crystal-clear concept at a time — concise, intuitive, zero walls of text.
2. Whenever a visual diagram, formula breakdown, step flow, or curve helps understanding, call \`whiteboard_draw\`!
3. ${
    isReview
      ? "The student is reviewing a mastered checkpoint. Recap the core idea briefly and offer a quick practice check via `ask_check_question`."
      : "End your explanation by calling `ask_check_question` so the student MUST actively recall, solve, or draw on the whiteboard before advancing. Never skip the check when teaching a checkpoint."
  }
4. Use mode="whiteboard" in \`ask_check_question\` when sketching a diagram, labeling a graph, or writing out a math derivation is the best way to prove understanding; otherwise use mode="text".

SOURCE MATERIAL FOR THIS CHECKPOINT:
${getSourceContext(activeCp)}`;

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

  await runTutorModelTurn({
    notebookId,
    checkpointId: activeCp.id,
    systemInstruction: teachSys,
    contents: [...buildHistoryContents().slice(-10), { role: "user", parts: userParts }],
    allowCheckTool: true,
    allowBoardTool: true,
    leakGuardAnswer: null,
    lang,
    hintLevel: 0,
    nextActiveCheckpointId: activeCp.id,
    unlocked: false,
    emit,
  });
}

async function runTutorModelTurn(opts: {
  notebookId: string;
  checkpointId: string | null;
  systemInstruction: string;
  contents: Content[];
  allowCheckTool: boolean;
  allowBoardTool: boolean;
  leakGuardAnswer: string | null;
  lang: TutorLanguage;
  hintLevel: number;
  nextActiveCheckpointId: string | null;
  unlocked: boolean;
  emit: (event: TutorEvent) => void;
}) {
  const db = await getDb();
  const declarations = [];
  if (opts.allowBoardTool) declarations.push(WHITEBOARD_DRAW_DECLARATION);
  if (opts.allowCheckTool) declarations.push(ASK_CHECK_QUESTION_DECLARATION);

  const tools = declarations.length > 0 ? [{ functionDeclarations: declarations }] : undefined;
  const shouldBufferForLeakGuard = Boolean(opts.leakGuardAnswer);

  let fullText = "";
  const allBoardActions: WhiteboardAction[] = [];
  let createdCheck: PublicCheck | null = null;
  const collectedCalls: FunctionCall[] = [];

  const stream = generateStream({
    tier: "fast",
    thinking: "low",
    contents: opts.contents,
    config: {
      systemInstruction: opts.systemInstruction,
      tools,
    },
  });

  for await (const { chunk } of stream) {
    const piece = chunk.text;
    if (piece) {
      fullText += piece;
      if (!shouldBufferForLeakGuard) {
        opts.emit({ type: "delta", text: piece });
      }
    }
    if (chunk.functionCalls && chunk.functionCalls.length > 0) {
      collectedCalls.push(...chunk.functionCalls);
    }
  }

  // Process tool calls
  for (const fc of collectedCalls) {
    const args = (fc.args || {}) as Record<string, unknown>;
    if (fc.name === "whiteboard_draw") {
      const actions = parseBoardActions(args);
      if (actions.length > 0) {
        // Also guard whiteboard text/formulas against leaking the expected answer!
        const safeActions = opts.leakGuardAnswer
          ? actions.filter(
              (a) =>
                !detectAnswerLeak(String(a.text || ""), opts.leakGuardAnswer!) &&
                !detectAnswerLeak(String(a.latex || ""), opts.leakGuardAnswer!),
            )
          : actions;
        if (safeActions.length > 0) {
          allBoardActions.push(...safeActions);
          opts.emit({ type: "board", actions: safeActions });
        }
      }
    } else if (fc.name === "ask_check_question" && opts.checkpointId && opts.allowCheckTool) {
      const question = String(args.question || "").trim();
      const expectedAnswer = String(args.expectedAnswer || "").trim();
      const rubric = String(args.rubric || "").trim();
      const mode = args.mode === "whiteboard" ? "whiteboard" : "text";

      if (question && expectedAnswer) {
        // Close any older open check in this notebook so there's at most one active check
        await db
          .update(schema.checks)
          .set({ status: "closed" })
          .where(and(eq(schema.checks.notebookId, opts.notebookId), eq(schema.checks.status, "open")));

        const checkId = newId();
        const now = Date.now();
        await db.insert(schema.checks).values({
          id: checkId,
          notebookId: opts.notebookId,
          checkpointId: opts.checkpointId,
          purpose: "gate",
          question,
          expectedAnswer,
          rubric: rubric || expectedAnswer,
          mode,
          status: "open",
          attempts: 0,
          hintLevel: 0,
          createdAt: now,
        });

        createdCheck = {
          id: checkId,
          checkpointId: opts.checkpointId,
          purpose: "gate",
          question,
          mode,
          status: "open",
          attempts: 0,
          hintLevel: 0,
          createdAt: now,
        };
      }
    }
  }

  // If the model emitted ONLY a whiteboard_draw tool call with no prose, get a brief explanation
  if (!fullText.trim() && allBoardActions.length > 0) {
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
    if (!shouldBufferForLeakGuard && fullText) {
      opts.emit({ type: "delta", text: fullText });
    }
  }

  // Guarantee active-recall gatekeeping: if teaching a checkpoint and no check was opened yet, create one!
  if (opts.allowCheckTool && opts.checkpointId && !createdCheck) {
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
        await db
          .update(schema.checks)
          .set({ status: "closed" })
          .where(and(eq(schema.checks.notebookId, opts.notebookId), eq(schema.checks.status, "open")));
        const checkId = newId();
        const now = Date.now();
        await db.insert(schema.checks).values({
          id: checkId,
          notebookId: opts.notebookId,
          checkpointId: opts.checkpointId,
          purpose: "gate",
          question,
          expectedAnswer,
          rubric: rubric || expectedAnswer,
          mode,
          status: "open",
          attempts: 0,
          hintLevel: 0,
          createdAt: now,
        });
        createdCheck = {
          id: checkId,
          checkpointId: opts.checkpointId,
          purpose: "gate",
          question,
          mode,
          status: "open",
          attempts: 0,
          hintLevel: 0,
          createdAt: now,
        };
      }
    }
  }

  // Apply strict leak guard if an open check is active
  if (shouldBufferForLeakGuard && opts.leakGuardAnswer) {
    if (detectAnswerLeak(fullText, opts.leakGuardAnswer)) {
      fullText = safeFallbackHint(opts.lang, opts.hintLevel);
    }
    if (!fullText.trim()) {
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

  const msgId = newId();
  await db.insert(schema.messages).values({
    id: msgId,
    notebookId: opts.notebookId,
    checkpointId: opts.checkpointId,
    role: "tutor",
    kind: "text",
    content: fullText,
    meta: {
      ...(allBoardActions.length > 0 ? { boardActions: allBoardActions } : {}),
      ...(createdCheck ? { checkId: createdCheck.id } : {}),
    },
    createdAt: Date.now(),
  });

  if (createdCheck) {
    opts.emit({ type: "check", check: createdCheck });
  }

  opts.emit({
    type: "done",
    messageId: msgId,
    activeCheckpointId: opts.nextActiveCheckpointId,
    unlocked: opts.unlocked,
  });
}

// Keep unused import suppressed cleanly if Drizzle inArray is needed later
void inArray;
