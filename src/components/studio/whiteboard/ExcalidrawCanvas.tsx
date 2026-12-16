"use client";

import { useEffect, useRef, useState } from "react";
import { Excalidraw, convertToExcalidrawElements, exportToBlob } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { Send, Trash2, Check, Loader2, Sigma } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Markdown } from "@/components/ui/Markdown";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useTheme } from "@/lib/theme/provider";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { actionToSkeleton, summarizeScene, type BoxRect } from "@/lib/whiteboard/dsl";

type ExcalidrawApi = {
  getSceneElements: () => readonly Record<string, unknown>[];
  getAppState: () => Record<string, unknown>;
  getFiles: () => Record<string, unknown>;
  updateScene: (scene: { elements?: unknown[]; appState?: Record<string, unknown> }) => void;
  scrollToContent: (target?: unknown, opts?: { fitToContent?: boolean; animate?: boolean }) => void;
  resetScene: () => void;
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export default function ExcalidrawCanvas() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const { notebook, mutateNotebook, boardQueue, clearBoardQueue, triggerChat } = useWorkspace();

  const activeCp =
    notebook.checkpoints.find((c) => c.id === notebook.activeCheckpointId) ??
    notebook.checkpoints.find((c) => c.status === "pending") ??
    null;

  const boardKey = activeCp ? activeCp.id : "free";

  const apiRef = useRef<ExcalidrawApi | null>(null);
  const boxMapRef = useRef<Map<string, BoxRect>>(new Map());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedKeyRef = useRef<string | null>(null);
  const isApplyingExternalRef = useRef(false);
  const boardsRef = useRef(notebook.boards);
  useEffect(() => {
    boardsRef.current = notebook.boards;
  }, [notebook.boards]);

  const [apiReady, setApiReady] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [formulas, setFormulas] = useState<string[]>([]);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  // Load saved board instantly from IndexedDB state whenever switching checkpoints
  useEffect(() => {
    if (!apiReady || !apiRef.current) return;
    loadedKeyRef.current = null;
    isApplyingExternalRef.current = true;

    const saved = boardsRef.current[boardKey];
    const elements = Array.isArray(saved?.elements) ? saved.elements : [];
    const savedFormulas = Array.isArray(saved?.formulas) ? saved.formulas : [];

    boxMapRef.current.clear();
    for (const el of elements) {
      if (el?.id && typeof el.x === "number" && typeof el.y === "number") {
        boxMapRef.current.set(String(el.id), {
          x: el.x,
          y: el.y,
          w: Number(el.width || 120),
          h: Number(el.height || 50),
        });
      }
    }
    apiRef.current.updateScene({ elements });
    const t0 = setTimeout(() => {
      setFormulas(savedFormulas);
      if (elements.length > 0) {
        apiRef.current?.scrollToContent(undefined, { fitToContent: true });
      }
      loadedKeyRef.current = boardKey;
      isApplyingExternalRef.current = false;
    }, 60);

    return () => clearTimeout(t0);
  }, [apiReady, boardKey]);

  async function persistScene(elements: readonly Record<string, unknown>[], currentFormulas: string[]) {
    if (loadedKeyRef.current !== boardKey) return;
    setSaveState("saving");
    try {
      const clean = elements.filter((e) => !e.isDeleted) as Record<string, unknown>[];
      await mutateNotebook((prev) => ({
        ...prev,
        boards: {
          ...prev.boards,
          [boardKey]: { elements: clean, formulas: currentFormulas, updatedAt: Date.now() },
        },
      }));
      setSaveState("saved");
    } catch {
      setSaveState("idle");
    }
  }

  // Animate queued AI drawing actions onto Excalidraw step by step
  useEffect(() => {
    if (!apiReady || !apiRef.current || boardQueue.length === 0) return;

    const batch = [...boardQueue];
    clearBoardQueue();

    let cancelled = false;
    (async () => {
      isApplyingExternalRef.current = true;
      let latestFormulas = [...formulas];

      for (const action of batch) {
        if (cancelled || !apiRef.current) break;
        const desc = actionToSkeleton(action, boxMapRef.current);

        if (desc.kind === "clear") {
          apiRef.current.updateScene({ elements: [] });
          latestFormulas = [];
          setFormulas([]);
        } else if (desc.kind === "erase" && desc.targetId) {
          const cur = apiRef.current.getSceneElements();
          apiRef.current.updateScene({
            elements: cur.filter((e) => e.id !== desc.targetId),
          });
        } else if (desc.kind === "add" && desc.skeletons && desc.skeletons.length > 0) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const newEls = convertToExcalidrawElements(desc.skeletons as any, { regenerateIds: false });
          const cur = apiRef.current.getSceneElements();
          apiRef.current.updateScene({ elements: [...cur, ...newEls] });

          if (desc.formulaLatex) {
            latestFormulas = [...latestFormulas.slice(-5), desc.formulaLatex];
            setFormulas(latestFormulas);
          }
        }

        await new Promise((r) => setTimeout(r, 180));
      }

      if (!cancelled && apiRef.current) {
        apiRef.current.scrollToContent(undefined, { fitToContent: true, animate: true });
        await persistScene(apiRef.current.getSceneElements(), latestFormulas);
      }
      isApplyingExternalRef.current = false;
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiReady, boardQueue]);

  function handleChange(elements: readonly Record<string, unknown>[]) {
    if (isApplyingExternalRef.current || loadedKeyRef.current !== boardKey) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void persistScene(elements, formulas);
    }, 800);
  }

  async function confirmClear() {
    setShowClearConfirm(false);
    if (!apiRef.current) return;
    boxMapRef.current.clear();
    apiRef.current.resetScene();
    setFormulas([]);
    await persistScene([], []);
  }

  async function handleSubmitToTutor() {
    if (!apiRef.current || submitting) return;
    const elements = apiRef.current.getSceneElements().filter((e) => !e.isDeleted);
    if (elements.length === 0) return;

    setSubmitting(true);
    try {
      const blob = await exportToBlob({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        elements: elements as any,
        appState: {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ...(apiRef.current.getAppState() as any),
          exportWithDarkMode: false,
          exportBackground: true,
          viewBackgroundColor: "#ffffff",
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        files: apiRef.current.getFiles() as any,
        mimeType: "image/png",
        maxWidthOrHeight: 1400,
      });

      const imageBase64 = await blobToBase64(blob);
      const sceneSummary = summarizeScene(elements);
      triggerChat({
        board: { imageBase64, sceneSummary },
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="h-full flex flex-col bg-panel">
      <div className="px-3 py-2 border-b border-line flex items-center justify-between gap-2 shrink-0 bg-bg/60">
        <div className="min-w-0 flex items-center gap-2">
          <span className="text-xs font-medium text-ink truncate">
            {activeCp ? t("board.stepBoard", { title: activeCp.title }) : t("board.free")}
          </span>
          {saveState === "saving" && <span className="text-[11px] text-muted shrink-0">{t("board.saving")}</span>}
          {saveState === "saved" && (
            <span className="text-[11px] text-ok inline-flex items-center gap-0.5 shrink-0">
              <Check className="w-3 h-3" />
              {t("board.saved")}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowClearConfirm(true)}
            title={t("board.clear")}
            className="h-9 px-2.5 rounded-xl text-xs font-medium text-muted hover:text-bad hover:bg-bad-soft inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t("board.clear")}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSubmitToTutor()}
            disabled={submitting}
            className="h-9 px-3.5 rounded-xl bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-xs hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>{t("board.submit")}</span>
          </button>
        </div>
      </div>

      {formulas.length > 0 && (
        <div className="px-3 py-1.5 border-b border-line bg-accent-soft/25 flex items-center gap-2 overflow-x-auto scroll-thin shrink-0">
          <Sigma className="w-3.5 h-3.5 text-accent shrink-0" />
          {formulas.map((f, i) => {
            const clean = f.trim().replace(/^\$\$?|\$\$?$/g, "");
            return (
              <div key={i} className="px-2.5 py-1 rounded-lg bg-panel border border-line text-xs shrink-0">
                <Markdown content={`$${clean}$`} inline />
              </div>
            );
          })}
        </div>
      )}

      <div className="flex-1 min-h-0 relative touch-none">
        <Excalidraw
          theme={theme}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          excalidrawAPI={(api: any) => {
            apiRef.current = api;
            setApiReady(true);
          }}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          onChange={(els: any) => handleChange(els)}
          detectScroll={false}
          UIOptions={{
            canvasActions: {
              loadScene: false,
              saveToActiveFile: false,
              export: { saveFileToDisk: true },
              toggleTheme: false,
            },
          }}
        />
      </div>

      {showClearConfirm && (
        <ConfirmModal
          title={t("board.clear")}
          message={t("board.clearConfirm")}
          confirmLabel={t("common.confirm")}
          cancelLabel={t("common.cancel")}
          tone="danger"
          onCancel={() => setShowClearConfirm(false)}
          onConfirm={() => void confirmClear()}
        />
      )}
    </div>
  );
}
