"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { NotebookWorkspaceData, StudioTab, TutorLanguage } from "@/lib/types";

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
  data: NotebookWorkspaceData;
  setData: React.Dispatch<React.SetStateAction<NotebookWorkspaceData>>;
  refresh: () => Promise<void>;
  updateNotebook: (patch: { title?: string; emoji?: string; language?: TutorLanguage }) => Promise<void>;
  studioTab: StudioTab;
  setStudioTab: (tab: StudioTab) => void;
  mobilePane: MobilePane;
  setMobilePane: (pane: MobilePane) => void;
  boardFocus: boolean;
  setBoardFocus: (v: boolean) => void;
  // Whiteboard <-> Tutor bridge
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
  initial: NotebookWorkspaceData;
  children: React.ReactNode;
}) {
  const [data, setData] = useState<NotebookWorkspaceData>(initial);
  const [studioTab, setStudioTab] = useState<StudioTab>("whiteboard");
  const [mobilePane, setMobilePane] = useState<MobilePane>("chat");
  const [boardFocus, setBoardFocus] = useState(false);
  const [boardQueue, setBoardQueue] = useState<WhiteboardAction[]>([]);
  const chatTriggerRef = useRef<ChatTrigger | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/notebooks/${data.notebook.id}`, { cache: "no-store" });
    if (res.ok) {
      const fresh: NotebookWorkspaceData = await res.json();
      setData(fresh);
    }
  }, [data.notebook.id]);

  const updateNotebook = useCallback(
    async (patch: { title?: string; emoji?: string; language?: TutorLanguage }) => {
      const res = await fetch(`/api/notebooks/${data.notebook.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        setData((prev) => ({
          ...prev,
          notebook: { ...prev.notebook, ...patch, updatedAt: Date.now() },
        }));
      }
    },
    [data.notebook.id],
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
      data,
      setData,
      refresh,
      updateNotebook,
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
      data,
      refresh,
      updateNotebook,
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
