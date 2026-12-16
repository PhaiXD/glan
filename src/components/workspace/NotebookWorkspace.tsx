"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, ArrowLeft } from "lucide-react";
import { WorkspaceProvider } from "./WorkspaceContext";
import { WorkspaceShell } from "./WorkspaceShell";
import { LeftPanel } from "@/components/sources/LeftPanel";
import { TutorChat } from "@/components/chat/TutorChat";
import { QuizPanel } from "@/components/studio/quiz/QuizPanel";
import { FlashcardsPanel } from "@/components/studio/flashcards/FlashcardsPanel";
import { NotesPanel } from "@/components/studio/notes/NotesPanel";
import { WhiteboardPanel } from "@/components/studio/whiteboard/WhiteboardPanel";
import { getLocalNotebook } from "@/lib/local/db";
import type { LocalNotebook } from "@/lib/local/types";

export function NotebookWorkspace({ id }: { id: string }) {
  const [nb, setNb] = useState<LocalNotebook | null>(null);
  const [notFoundState, setNotFoundState] = useState(false);

  useEffect(() => {
    let active = true;
    getLocalNotebook(id).then((found) => {
      if (!active) return;
      if (found) setNb(found);
      else setNotFoundState(true);
    });
    return () => {
      active = false;
    };
  }, [id]);

  if (notFoundState) {
    return (
      <div className="min-h-dvh bg-bg flex flex-col items-center justify-center p-6 text-center gap-4">
        <p className="text-base font-semibold text-ink">Notebook not found on this device</p>
        <p className="text-xs text-muted max-w-sm">
          If you created this notebook on another device, sign in with Google Drive on the home screen to sync it here.
        </p>
        <Link
          href="/"
          className="h-10 px-4 rounded-xl bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to notebooks</span>
        </Link>
      </div>
    );
  }

  if (!nb) {
    return (
      <div className="min-h-dvh bg-bg flex items-center justify-center text-muted gap-2 text-xs">
        <Loader2 className="w-4 h-4 animate-spin text-accent" />
        <span>Opening notebook…</span>
      </div>
    );
  }

  return (
    <WorkspaceProvider initial={nb}>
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
