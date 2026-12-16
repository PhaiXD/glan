import type { ChatMessage, TutorLanguage } from "@/lib/types";

export const DEFAULT_LOCAL_MODELS = {
  fast: "gemini-3-flash-preview,gemini-3.5-flash-lite",
  deep: "gemini-3-flash-preview,gemini-3.5-flash-lite",
  syllabus: "gemini-3-flash-preview,gemini-3.5-flash-lite",
};

export interface LocalSettings {
  apiKey: string;
  /** Multiple Gemini API keys for automatic failover on rate limits (429 / quota). */
  apiKeys?: string[];
  models: {
    fast: string;
    deep: string;
    syllabus: string;
  };
  updatedAt: number;
}

export function getNormalizedApiKeys(settings: Pick<LocalSettings, "apiKey" | "apiKeys"> | null | undefined): string[] {
  if (!settings) return [];
  const raw = [...(Array.isArray(settings.apiKeys) ? settings.apiKeys : []), settings.apiKey || ""];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = String(item || "").trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export interface LocalSourceSection {
  id: string;
  idx: number;
  title: string;
  content: string;
}

export interface LocalSource {
  id: string;
  name: string;
  mime: string;
  size: number;
  status: "uploaded" | "processing" | "ready" | "error";
  error: string | null;
  markdown: string | null;
  sections: LocalSourceSection[];
  createdAt: number;
}

export interface LocalModule {
  id: string;
  idx: number;
  title: string;
  summary: string;
}

export interface LocalCheckpoint {
  id: string;
  moduleId: string;
  idx: number;
  title: string;
  objective: string;
  keyPoints: string[];
  sectionIds: string[];
  /** Server-sealed AES-256-GCM mastery rubric (unreadable by browser). */
  sealedMastery: string;
  status: "pending" | "mastered" | "skipped";
  attempts: number;
  masteredAt: number | null;
}

export interface LocalCheck {
  id: string;
  checkpointId: string;
  purpose: "gate" | "testout" | "review";
  question: string;
  mode: "text" | "whiteboard";
  status: "open" | "passed" | "closed";
  attempts: number;
  hintLevel: number;
  createdAt: number;
  /** Server-sealed AES-256-GCM expected answer & rubric. */
  sealedToken: string;
}

export interface LocalBoardScene {
  elements: Record<string, unknown>[];
  formulas?: string[];
  updatedAt: number;
}

export interface LocalFlashcard {
  id: string;
  checkpointId: string | null;
  front: string;
  back: string;
  origin: "ai" | "user";
  fsrs: Record<string, unknown>;
  due: number;
  createdAt: number;
}

export interface LocalQuizQuestion {
  id: string;
  type: "mcq" | "short";
  question: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  checkpointId?: string | null;
}

export interface LocalQuiz {
  id: string;
  scope: "checkpoint" | "module" | "all";
  title: string;
  questions: LocalQuizQuestion[];
  createdAt: number;
}

export interface LocalQuizAttempt {
  id: string;
  quizId: string;
  answers: { questionId: string; answer: string; correct: boolean }[];
  score: number;
  total: number;
  weakCheckpointIds: string[];
  createdAt: number;
}

export interface LocalPretestResult {
  score: number;
  total: number;
  masteredTopics: string[];
  weakTopics: string[];
  completedAt: number;
}

export interface LocalFinalTestResult {
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  weakCheckpointIds: string[];
  completedAt: number;
}

export interface LocalNotebook {
  id: string;
  title: string;
  emoji: string;
  language: TutorLanguage;
  syllabusStatus: "none" | "generating" | "ready" | "error";
  syllabusError: string | null;
  activeCheckpointId: string | null;
  pretestResult?: LocalPretestResult | null;
  finalTestResult?: LocalFinalTestResult | null;
  sources: LocalSource[];
  modules: LocalModule[];
  checkpoints: LocalCheckpoint[];
  activeCheck: LocalCheck | null;
  messages: ChatMessage[];
  noteContent: string;
  boards: Record<string, LocalBoardScene>;
  flashcards: LocalFlashcard[];
  quizzes: LocalQuiz[];
  quizAttempts: LocalQuizAttempt[];
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export interface GlanBackupPayload {
  version: 1;
  settings: LocalSettings;
  notebooks: LocalNotebook[];
}
