export type TutorLanguage = "en" | "th";

export interface NotebookSummary {
  id: string;
  title: string;
  emoji: string;
  language: TutorLanguage;
  syllabusStatus: "none" | "generating" | "ready" | "error";
  sourceCount: number;
  masteredCount: number;
  totalCheckpoints: number;
  createdAt: number;
  updatedAt: number;
}

export interface SourceItem {
  id: string;
  notebookId: string;
  name: string;
  mime: string;
  size: number;
  status: "uploaded" | "processing" | "ready" | "error";
  error: string | null;
  markdown: string | null;
  createdAt: number;
  sections?: SourceSectionItem[];
}

export interface SourceSectionItem {
  id: string;
  sourceId: string;
  idx: number;
  title: string;
  content: string;
}

export interface ModuleItem {
  id: string;
  notebookId: string;
  idx: number;
  title: string;
  summary: string;
}

/**
 * Public checkpoint representation sent to the browser.
 * Notice: `masteryCriteria` is NEVER sent to the client.
 */
export interface PublicCheckpoint {
  id: string;
  notebookId: string;
  moduleId: string;
  idx: number;
  title: string;
  objective: string;
  keyPoints: string[];
  sectionIds: string[];
  status: "pending" | "mastered" | "skipped";
  attempts: number;
  masteredAt: number | null;
}

/**
 * Public check representation sent to the browser.
 * Notice: `expectedAnswer` and `rubric` are NEVER sent to the client.
 */
export interface PublicCheck {
  id: string;
  checkpointId: string;
  purpose: "gate" | "testout" | "review";
  question: string;
  mode: "text" | "whiteboard";
  status: "open" | "passed" | "closed";
  attempts: number;
  hintLevel: number;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  notebookId: string;
  checkpointId: string | null;
  role: "user" | "tutor" | "system";
  kind: "text" | "verdict" | "event";
  content: string;
  meta: Record<string, unknown> | null;
  createdAt: number;
}

export interface NotebookWorkspaceData {
  notebook: {
    id: string;
    title: string;
    emoji: string;
    language: TutorLanguage;
    syllabusStatus: "none" | "generating" | "ready" | "error";
    syllabusError: string | null;
    activeCheckpointId: string | null;
    createdAt: number;
    updatedAt: number;
  };
  sources: SourceItem[];
  modules: ModuleItem[];
  checkpoints: PublicCheckpoint[];
  activeCheck: PublicCheck | null;
  messages: ChatMessage[];
  noteContent: string;
}

export type StudioTab = "quiz" | "flashcards" | "notes" | "whiteboard";
