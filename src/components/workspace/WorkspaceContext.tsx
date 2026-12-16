"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getLocalNotebook, saveLocalNotebook } from "@/lib/local/db";
import type { LocalNotebook } from "@/lib/local/types";
import type { StudioTab, TutorLanguage } from "@/lib/types";

export interface WhiteboardAction {
  type: "text" | "rect" | "ellipse" | "arrow" | "line" | "formula" | "plot" | "highlight" | "erase" | "clear";
  id?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  text?: string;
  latex?: string;
  label?: string;
  from?: string;
  to?: string;
  color?: string;
  bg?: string;
  expr?: string;
  xMin?: number;
  xMax?: number;
  targetId?: string;
}

export interface BoardSubmission {
  imageBase64: string;
  sceneSummary: string;
  note?: string;
}

type MobilePane = "sources" | "chat" | "studio";

type ChatTrigger = (payload: {
  text?: string;
  action?: "teach" | "hint" | "stuck" | "explain" | "testout" | "review" | "free";
  checkpointId?: string;
  board?: BoardSubmission;
}) => void;

type Ctx = {
  notebook: LocalNotebook;
  /** Instantly updates React state and saves to IndexedDB (triggers debounced Drive sync). */
  mutateNotebook: (updater: (prev: LocalNotebook) => LocalNotebook) => Promise<LocalNotebook>;
  updateNotebookMeta: (patch: { title?: string; emoji?: string; language?: TutorLanguage }) => Promise<void>;
  studioTab: StudioTab;
  setStudioTab: (tab: StudioTab) => void;
  mobilePane: MobilePane;
  setMobilePane: (pane: MobilePane) => void;
  boardFocus: boolean;
  setBoardFocus: (v: boolean) => void;
  boardQueue: WhiteboardAction[];
  enqueueBoardActions: (actions: WhiteboardAction[]) => void;
  clearBoardQueue: () => void;
  registerChatTrigger: (fn: ChatTrigger | null) => void;
  triggerChat: ChatTrigger;
};

const WorkspaceContext = createContext<Ctx | null>(null);

export function WorkspaceProvider({
  initial,
  children,
}: {
  initial: LocalNotebook;
  children: React.ReactNode;
}) {
  const [notebook, setNotebook] = useState<LocalNotebook>(initial);
  const nbRef = useRef<LocalNotebook>(initial);
  useEffect(() => {
    nbRef.current = notebook;
  }, [notebook]);

  const [studioTab, setStudioTab] = useState<StudioTab>("whiteboard");
  const [mobilePane, setMobilePane] = useState<MobilePane>("chat");
  const [boardFocus, setBoardFocus] = useState(false);
  const [boardQueue, setBoardQueue] = useState<WhiteboardAction[]>([]);
  const chatTriggerRef = useRef<ChatTrigger | null>(null);

  // Refresh cleanly when Google Drive merges newer changes from another device
  useEffect(() => {
    const onMerged = () => {
      void getLocalNotebook(nbRef.current.id).then((fresh) => {
        if (fresh) setNotebook(fresh);
      });
    };
    window.addEventListener("glan:remote-merged", onMerged);
    return () => window.removeEventListener("glan:remote-merged", onMerged);
  }, []);

  const mutateNotebook = useCallback(async (updater: (prev: LocalNotebook) => LocalNotebook) => {
    const next = updater(nbRef.current);
    nbRef.current = next;
    setNotebook(next);
    const saved = await saveLocalNotebook(next);
    nbRef.current = saved;
    return saved;
  }, []);

  const updateNotebookMeta = useCallback(
    async (patch: { title?: string; emoji?: string; language?: TutorLanguage }) => {
      await mutateNotebook((prev) => ({ ...prev, ...patch }));
    },
    [mutateNotebook],
  );

  const enqueueBoardActions = useCallback((actions: WhiteboardAction[]) => {
    if (!actions.length) return;
    setBoardQueue((prev) => [...prev, ...actions]);
  }, []);

  const clearBoardQueue = useCallback(() => setBoardQueue([]), []);

  const registerChatTrigger = useCallback((fn: ChatTrigger | null) => {
    chatTriggerRef.current = fn;
  }, []);

  const triggerChat = useCallback<ChatTrigger>((payload) => {
    setMobilePane("chat");
    chatTriggerRef.current?.(payload);
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      notebook,
      mutateNotebook,
      updateNotebookMeta,
      studioTab,
      setStudioTab,
      mobilePane,
      setMobilePane,
      boardFocus,
      setBoardFocus,
      boardQueue,
      enqueueBoardActions,
      clearBoardQueue,
      registerChatTrigger,
      triggerChat,
    }),
    [
      notebook,
      mutateNotebook,
      updateNotebookMeta,
      studioTab,
      mobilePane,
      boardFocus,
      boardQueue,
      enqueueBoardActions,
      clearBoardQueue,
      registerChatTrigger,
      triggerChat,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}
