"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  Send,
  Lightbulb,
  HelpCircle,
  RefreshCw,
  PenTool,
  SkipForward,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Play,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Markdown } from "@/components/ui/Markdown";
import {
  useWorkspace,
  type BoardSubmission,
  type WhiteboardAction,
} from "@/components/workspace/WorkspaceContext";
import type { ChatMessage, PublicCheck } from "@/lib/types";

export function TutorChat() {
  const { t } = useI18n();
  const {
    data,
    setData,
    refresh,
    setStudioTab,
    setMobilePane,
    enqueueBoardActions,
    registerChatTrigger,
  } = useWorkspace();

  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<"evaluating" | "thinking" | null>(null);
  const [streamText, setStreamText] = useState("");
  const [error, setError] = useState("");
  const [showSkipModal, setShowSkipModal] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const activeCp =
    data.checkpoints.find((c) => c.id === data.notebook.activeCheckpointId) ??
    data.checkpoints.find((c) => c.status === "pending") ??
    null;

  const activeCheck = data.activeCheck;
  const totalCp = data.checkpoints.length;
  const allMastered = totalCp > 0 && data.checkpoints.every((c) => c.status === "mastered");

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [data.messages.length, streamText, phase, activeCheck?.id]);

  const sendTurn = useCallback(
    async (payload: {
      text?: string;
      action?: "teach" | "hint" | "stuck" | "explain" | "testout" | "review" | "free";
      checkpointId?: string;
      board?: BoardSubmission;
    }) => {
      if (busy) return;
      setBusy(true);
      setError("");
      setStreamText("");
      setPhase("thinking");

      const optimisticText =
        payload.text?.trim() ||
        (payload.board ? t("chat.boardAttached") : "");

      if (optimisticText) {
        const tempMsg: ChatMessage = {
          id: "temp-" + Date.now(),
          notebookId: data.notebook.id,
          checkpointId: payload.checkpointId ?? activeCp?.id ?? null,
          role: "user",
          kind: "text",
          content: optimisticText,
          meta: payload.board ? { hasBoard: true } : null,
          createdAt: Date.now(),
        };
        setData((prev) => ({ ...prev, messages: [...prev.messages, tempMsg] }));
      }

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch(`/api/notebooks/${data.notebook.id}/tutor`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const errBody = await res.json().catch(() => ({}));
          setError(errBody.error || t("common.error"));
          setBusy(false);
          setPhase(null);
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });

          const parts = buf.split("\n\n");
          buf = parts.pop() || "";

          for (const part of parts) {
            const lines = part.split("\n");
            let eventType = "";
            let dataLine = "";
            for (const line of lines) {
              if (line.startsWith("event:")) eventType = line.slice(6).trim();
              if (line.startsWith("data:")) dataLine += line.slice(5).trim();
            }
            if (!dataLine) continue;
            let parsed: Record<string, unknown>;
            try {
              parsed = JSON.parse(dataLine);
            } catch {
              continue;
            }

            if (eventType === "status") {
              setPhase((parsed.phase as "evaluating" | "thinking") || "thinking");
            } else if (eventType === "delta") {
              setStreamText((prev) => prev + String(parsed.text || ""));
            } else if (eventType === "board") {
              const actions = (parsed.actions || []) as WhiteboardAction[];
              if (actions.length > 0) {
                enqueueBoardActions(actions);
                setStudioTab("whiteboard");
              }
            } else if (eventType === "check") {
              const chk = parsed.check as PublicCheck;
              setData((prev) => ({ ...prev, activeCheck: chk }));
            } else if (eventType === "verdict") {
              if (parsed.unlocked) {
                setData((prev) => ({ ...prev, activeCheck: null }));
              }
            } else if (eventType === "error") {
              setError(String(parsed.message || t("common.error")));
            }
          }
        }

        await refresh();
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") {
          setError((e as Error)?.message || t("common.error"));
        }
      } finally {
        setBusy(false);
        setPhase(null);
        setStreamText("");
        abortRef.current = null;
      }
    },
    [busy, data.notebook.id, activeCp?.id, enqueueBoardActions, refresh, setData, setStudioTab, t],
  );

  useEffect(() => {
    registerChatTrigger((payload) => {
      void sendTurn(payload);
    });
    return () => registerChatTrigger(null);
  }, [registerChatTrigger, sendTurn]);

  function handleSend() {
    const clean = input.trim();
    if (!clean || busy) return;
    setInput("");
    void sendTurn({ text: clean });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  async function confirmSkip() {
    if (!activeCp) return;
    setShowSkipModal(false);
    const res = await fetch(`/api/notebooks/${data.notebook.id}/checkpoints/${activeCp.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "skip" }),
    });
    if (res.ok) {
      await refresh();
    }
  }

  function openWhiteboard(replayActions?: WhiteboardAction[]) {
    if (replayActions && replayActions.length > 0) {
      enqueueBoardActions(replayActions);
    }
    setStudioTab("whiteboard");
    setMobilePane("studio");
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Checkpoint header bar */}
      <div className="px-4 py-2.5 border-b border-line flex items-center justify-between gap-3 shrink-0 bg-panel">
        <div className="min-w-0">
          {activeCp ? (
            <>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-accent-soft text-accent shrink-0">
                  {t("chat.checkpoint", { n: activeCp.idx + 1, total: totalCp })}
                </span>
                <h2 className="text-sm font-semibold text-ink truncate">{activeCp.title}</h2>
              </div>
              <p className="text-xs text-muted truncate mt-0.5">{activeCp.objective}</p>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-accent shrink-0" />
              <span className="text-sm font-medium text-ink">
                {allMastered ? t("roadmap.complete") : t("chat.free")}
              </span>
            </div>
          )}
        </div>

        {activeCp && activeCp.status === "pending" && (
          <button
            type="button"
            onClick={() => setShowSkipModal(true)}
            disabled={busy}
            className="h-8 px-2.5 rounded-full text-xs font-medium text-muted hover:text-warn hover:bg-warn-soft inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t("chat.skip")}</span>
          </button>
        )}
      </div>

      {/* Messages feed */}
      <div className="flex-1 min-h-0 overflow-y-auto scroll-thin px-4 py-4 space-y-4">
        {data.messages.length === 0 && !streamText && !busy ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8">
            <div className="w-12 h-12 rounded-2xl bg-accent-soft text-accent flex items-center justify-center mb-3">
              <Sparkles className="w-6 h-6" />
            </div>
            {activeCp ? (
              <>
                <h3 className="text-base font-semibold text-ink mb-1">{activeCp.title}</h3>
                <p className="text-xs text-muted max-w-sm mb-5 leading-relaxed">{activeCp.objective}</p>
                <button
                  type="button"
                  onClick={() => sendTurn({ action: "teach", checkpointId: activeCp.id })}
                  className="h-11 px-5 rounded-full bg-accent text-white text-sm font-medium inline-flex items-center gap-2 shadow-xs hover:opacity-95 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>{t("chat.start")}</span>
                </button>
              </>
            ) : (
              <p className="text-xs text-muted max-w-sm leading-relaxed">{t("chat.noRoadmap")}</p>
            )}
          </div>
        ) : (
          <>
            {data.messages.map((m) => {
              if (m.kind === "verdict") {
                const v = (m.meta?.verdict as string) || m.content;
                const misconceptions = (m.meta?.misconceptions as string[]) || [];
                const style =
                  v === "pass"
                    ? "bg-ok-soft text-ok border-ok/20"
                    : v === "partial"
                      ? "bg-warn-soft text-warn border-warn/20"
                      : "bg-bad-soft text-bad border-bad/20";
                const label =
                  v === "pass"
                    ? t("chat.verdict.pass")
                    : v === "partial"
                      ? t("chat.verdict.partial")
                      : t("chat.verdict.fail");
                return (
                  <div key={m.id} className={`rounded-2xl border px-3.5 py-2.5 text-xs ${style}`}>
                    <div className="flex items-center gap-2 font-semibold">
                      {v === "pass" ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                      <span>{label}</span>
                    </div>
                    {misconceptions.length > 0 && v !== "pass" && (
                      <ul className="mt-1.5 pl-6 list-disc space-y-0.5 opacity-90">
                        {misconceptions.map((g, i) => (
                          <li key={i}>{g}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              }

              if (m.role === "system") {
                return (
                  <div key={m.id} className="text-center">
                    <span className="inline-block text-[11px] text-muted bg-panel-2 px-3 py-1 rounded-full">
                      {m.content}
                    </span>
                  </div>
                );
              }

              if (m.role === "user") {
                return (
                  <div key={m.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent text-white px-4 py-2.5 text-sm">
                      {Boolean(m.meta?.hasBoard) && (
                        <div className="inline-flex items-center gap-1 text-[11px] bg-white/15 px-2 py-0.5 rounded-full mb-1.5">
                          <PenTool className="w-3 h-3" />
                          <span>{t("chat.boardAttached")}</span>
                        </div>
                      )}
                      <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                    </div>
                  </div>
                );
              }

              // Tutor bubble
              const boardActions = (m.meta?.boardActions as WhiteboardAction[] | undefined) || [];
              return (
                <div key={m.id} className="flex flex-col items-start gap-2">
                  <div className="max-w-[95%] text-sm text-ink">
                    <Markdown content={m.content} />
                  </div>
                  {boardActions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openWhiteboard(boardActions)}
                      className="h-8 px-3 rounded-full bg-accent-soft/70 text-accent text-xs font-medium inline-flex items-center gap-1.5 hover:bg-accent-soft cursor-pointer"
                    >
                      <PenTool className="w-3.5 h-3.5" />
                      <span>{t("chat.boardDrawn")} · {t("chat.openBoard")}</span>
                    </button>
                  )}
                </div>
              );
            })}

            {/* Streaming / busy state */}
            {busy && (
              <div className="flex flex-col items-start gap-2">
                {streamText ? (
                  <div className="max-w-[95%] text-sm text-ink">
                    <Markdown content={streamText} />
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-panel-2 text-xs text-muted">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                    <span>{phase === "evaluating" ? "Checking your answer…" : t("chat.thinking")}</span>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {error && (
          <div className="rounded-2xl bg-bad-soft text-bad px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
            <span>{error}</span>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Pinned active check question card */}
      {activeCheck && (
        <div className="mx-3 mb-2 rounded-2xl border border-accent/30 bg-accent-soft/35 px-3.5 py-3 shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-accent flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t("chat.checkTitle")}
            </span>
            {activeCheck.mode === "whiteboard" && (
              <button
                type="button"
                onClick={() => openWhiteboard()}
                className="h-7 px-2.5 rounded-full bg-accent text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <PenTool className="w-3 h-3" />
                <span>{t("chat.answerOnBoard")}</span>
              </button>
            )}
          </div>
          <div className="text-xs sm:text-sm text-ink">
            <Markdown content={activeCheck.question} />
          </div>
          {activeCheck.mode === "whiteboard" && (
            <p className="text-[11px] text-muted">{t("chat.checkBoard")}</p>
          )}
        </div>
      )}

      {/* Quick actions row */}
      <div className="px-3 pb-2 flex items-center gap-1.5 overflow-x-auto scroll-thin shrink-0">
        {activeCheck ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => sendTurn({ action: "hint" })}
              className="h-9 px-3 rounded-full bg-panel-2 hover:bg-accent-soft text-xs font-medium text-ink inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <Lightbulb className="w-3.5 h-3.5 text-warn" />
              <span>{t("chat.hint")}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => sendTurn({ action: "stuck" })}
              className="h-9 px-3 rounded-full bg-panel-2 hover:bg-accent-soft text-xs font-medium text-ink inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5 text-accent" />
              <span>{t("chat.stuck")}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => sendTurn({ action: "explain" })}
              className="h-9 px-3 rounded-full bg-panel-2 hover:bg-accent-soft text-xs font-medium text-ink inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-muted" />
              <span>{t("chat.explain")}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => openWhiteboard()}
              className="h-9 px-3 rounded-full bg-panel-2 hover:bg-accent-soft text-xs font-medium text-ink inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <PenTool className="w-3.5 h-3.5 text-accent" />
              <span>{t("chat.answerOnBoard")}</span>
            </button>
          </>
        ) : activeCp ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => sendTurn({ action: "teach", checkpointId: activeCp.id })}
            className="h-9 px-3.5 rounded-full bg-accent-soft text-accent text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-accent" />
            <span>{data.messages.length === 0 ? t("chat.start") : t("chat.testMe")}</span>
          </button>
        ) : null}
      </div>

      {/* Composer */}
      <div className="p-3 pt-1 border-t border-line bg-panel shrink-0">
        <div className="flex items-end gap-2 bg-panel-2 rounded-2xl p-1.5 pl-3.5 focus-within:ring-2 focus-within:ring-accent/30">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t("chat.placeholder")}
            rows={1}
            disabled={busy}
            className="flex-1 bg-transparent outline-none text-sm py-2 resize-none max-h-32 leading-snug"
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={busy || !input.trim()}
            aria-label={t("chat.send")}
            className="w-10 h-10 rounded-xl bg-accent text-white flex items-center justify-center shrink-0 hover:opacity-95 disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Skip warning dialog */}
      {showSkipModal && activeCp && (
        <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-panel border border-line shadow-xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-warn-soft text-warn flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-ink">{t("chat.skipTitle")}</h3>
            </div>
            <p className="text-xs text-muted leading-relaxed">
              {t("chat.skipBody", { title: activeCp.title })}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowSkipModal(false)}
                className="h-10 px-4 rounded-xl text-xs font-medium text-muted hover:bg-panel-2 cursor-pointer"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={confirmSkip}
                className="h-10 px-4 rounded-xl bg-warn text-white text-xs font-medium hover:opacity-95 cursor-pointer"
              >
                {t("chat.skipConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
