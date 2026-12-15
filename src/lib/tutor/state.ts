export type StoredCheckpointStatus = "pending" | "mastered" | "skipped";
export type VisualCheckpointState = "mastered" | "skipped" | "current" | "locked";
export type EvalVerdict = "pass" | "partial" | "fail";

export interface MinimalCheckpoint {
  id: string;
  idx: number;
  status: StoredCheckpointStatus;
}

/**
 * The frontier is the earliest checkpoint that has neither been mastered nor skipped.
 */
export function getFrontierCheckpoint<T extends MinimalCheckpoint>(checkpoints: T[]): T | null {
  const sorted = [...checkpoints].sort((a, b) => a.idx - b.idx);
  return sorted.find((c) => c.status === "pending") ?? null;
}

/**
 * Derives the UI state for each checkpoint from DB status + linear progression.
 */
export function getVisualState<T extends MinimalCheckpoint>(
  checkpoint: T,
  allCheckpoints: T[],
): VisualCheckpointState {
  if (checkpoint.status === "mastered") return "mastered";
  if (checkpoint.status === "skipped") return "skipped";
  const frontier = getFrontierCheckpoint(allCheckpoints);
  if (frontier && frontier.id === checkpoint.id) return "current";
  return "locked";
}

/**
 * Server-enforced gatekeeping decision.
 * ONLY a "pass" verdict from the independent evaluator can mark a checkpoint mastered
 * and unlock the next checkpoint. Whatever the tutor model says in prose is ignored.
 */
export function applyEvaluatorVerdict<T extends MinimalCheckpoint>(opts: {
  verdict: EvalVerdict;
  checkpointId: string;
  checkpoints: T[];
  currentHintLevel: number;
}): {
  unlocked: boolean;
  newStatus: StoredCheckpointStatus;
  nextActiveCheckpointId: string | null;
  nextHintLevel: number;
  roadmapComplete: boolean;
} {
  const { verdict, checkpointId, checkpoints, currentHintLevel } = opts;
  const target = checkpoints.find((c) => c.id === checkpointId);
  if (!target) {
    throw new Error(`Checkpoint ${checkpointId} not found`);
  }

  if (verdict !== "pass") {
    return {
      unlocked: false,
      newStatus: target.status,
      nextActiveCheckpointId: checkpointId,
      nextHintLevel: Math.min(3, currentHintLevel + 1),
      roadmapComplete: false,
    };
  }

  const updated = checkpoints.map((c) =>
    c.id === checkpointId ? { ...c, status: "mastered" as StoredCheckpointStatus } : c,
  );
  const nextFrontier = getFrontierCheckpoint(updated);

  return {
    unlocked: true,
    newStatus: "mastered",
    nextActiveCheckpointId: nextFrontier ? nextFrontier.id : checkpointId,
    nextHintLevel: 0,
    roadmapComplete: nextFrontier === null,
  };
}

/**
 * Explicit user-confirmed skip (after warning modal).
 * Marks checkpoint as "skipped" (unverified) and advances to the next pending step.
 */
export function applyConfirmedSkip<T extends MinimalCheckpoint>(opts: {
  checkpointId: string;
  checkpoints: T[];
}): {
  newStatus: StoredCheckpointStatus;
  nextActiveCheckpointId: string | null;
  roadmapComplete: boolean;
} {
  const { checkpointId, checkpoints } = opts;
  const target = checkpoints.find((c) => c.id === checkpointId);
  if (!target) throw new Error(`Checkpoint ${checkpointId} not found`);
  if (target.status === "mastered") {
    return {
      newStatus: "mastered",
      nextActiveCheckpointId: getFrontierCheckpoint(checkpoints)?.id ?? checkpointId,
      roadmapComplete: getFrontierCheckpoint(checkpoints) === null,
    };
  }

  const updated = checkpoints.map((c) =>
    c.id === checkpointId ? { ...c, status: "skipped" as StoredCheckpointStatus } : c,
  );
  const nextFrontier = getFrontierCheckpoint(updated);
  return {
    newStatus: "skipped",
    nextActiveCheckpointId: nextFrontier ? nextFrontier.id : checkpointId,
    roadmapComplete: nextFrontier === null,
  };
}

/**
 * Checks whether the tutor's draft reply accidentally leaks the hidden expected answer.
 * Designed to catch direct answer giveaways while avoiding false positives on short words.
 */
export function detectAnswerLeak(reply: string, expectedAnswer: string): boolean {
  const cleanExpected = normalizeForLeak(expectedAnswer);
  if (cleanExpected.length < 4) return false;
  const cleanReply = normalizeForLeak(reply);
  if (!cleanReply) return false;

  // 1. Direct normalized containment of the full expected answer
  if (cleanReply.includes(cleanExpected)) return true;

  // 2. Numeric/formula expression match (e.g. "2x + 3" or "42.5") inside explicit answer phrases
  const answerCue =
    /(?:the (?:final |correct )?answer is|equals|คำตอบ(?:ที่ถูกต้อง)?คือ)\s*[:=]?\s*([^\n.!?]{2,60})/i;
  const match = reply.match(answerCue);
  if (match && normalizeForLeak(match[1]).includes(cleanExpected)) return true;

  return false;
}

function normalizeForLeak(s: string): string {
  return s
    .toLowerCase()
    .replace(/[`$*_{}()[\]\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
