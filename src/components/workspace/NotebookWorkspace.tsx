"use client";

import { WorkspaceProvider } from "./WorkspaceContext";
import { WorkspaceShell } from "./WorkspaceShell";
import { LeftPanel } from "@/components/sources/LeftPanel";
import { TutorChat } from "@/components/chat/TutorChat";
import { QuizPanel } from "@/components/studio/quiz/QuizPanel";
import { FlashcardsPanel } from "@/components/studio/flashcards/FlashcardsPanel";
import { NotesPanel } from "@/components/studio/notes/NotesPanel";
import { WhiteboardPanel } from "@/components/studio/whiteboard/WhiteboardPanel";
import type { NotebookWorkspaceData } from "@/lib/types";

export function NotebookWorkspace({ initial }: { initial: NotebookWorkspaceData }) {
  return (
    <WorkspaceProvider initial={initial}>
      <WorkspaceShell
        left={<LeftPanel />}
        center={<TutorChat />}
        quiz={<QuizPanel />}
        flashcards={<FlashcardsPanel />}
        notes={<NotesPanel />}
        whiteboard={<WhiteboardPanel />}
      />
    </WorkspaceProvider>
  );
}
