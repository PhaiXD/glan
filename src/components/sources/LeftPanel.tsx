"use client";

import { useState } from "react";
import {
  Plus,
  FileText,
  Trash2,
  RefreshCw,
  CheckCircle2,
  Lock,
  Play,
  AlertTriangle,
  Sparkles,
  Loader2,
  ChevronDown,
  ChevronRight,
  Award,
  Trophy,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { getFrontierCheckpoint, getVisualState, type StoredCheckpointStatus } from "@/lib/tutor/state";
import { aiHeaders } from "@/lib/local/aiFetch";
import { clientId } from "@/lib/local/db";
import type { DiagnosticProfile } from "@/lib/gemini/syllabus";
import type { LocalCheckpoint, LocalFinalTestResult, LocalModule, LocalSource } from "@/lib/local/types";
import type { ChatMessage } from "@/lib/types";
import { AddSourceModal } from "./AddSourceModal";
import { SourceViewerModal } from "./SourceViewerModal";
import { PretestModal } from "./PretestModal";
import { FinalTestModal } from "./FinalTestModal";
import { Markdown } from "@/components/ui/Markdown";
import { ConfirmModal } from "@/components/ui/ConfirmModal";

export function LeftPanel() {
  const { t } = useI18n();
  const { notebook, mutateNotebook, triggerChat } = useWorkspace();
  const [showAdd, setShowAdd] = useState(false);
  const [viewingSource, setViewingSource] = useState<LocalSource | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const [buildingRoadmap, setBuildingRoadmap] = useState(false);
  const [roadmapErr, setRoadmapErr] = useState("");
  const [testOutTarget, setTestOutTarget] = useState<LocalCheckpoint | null>(null);
  const [showPretest, setShowPretest] = useState(false);
  const [showRegenerateConfirm, setShowRegenerateConfirm] = useState(false);
  const [showFinalTest, setShowFinalTest] = useState(false);

  const readySources = notebook.sources.filter((s) => s.status === "ready");
  const totalCp = notebook.checkpoints.length;
  const masteredCp = notebook.checkpoints.filter((c) => c.status === "mastered").length;
  const pendingCp = notebook.checkpoints.filter((c) => c.status === "pending").length;
  const finalUnlocked = totalCp > 0 && pendingCp === 0;
  const finalRes = notebook.finalTestResult ?? null;
  const progressPct = totalCp > 0 ? Math.round((masteredCp / totalCp) * 100) : 0;

  const minimalCheckpoints = notebook.checkpoints.map((c) => ({
    id: c.id,
    idx: c.idx,
    status: c.status as StoredCheckpointStatus,
  }));

  async function addSource(src: LocalSource) {
    await mutateNotebook((prev) => ({
      ...prev,
      sources: [...prev.sources, src],
    }));
  }

  async function deleteSource(sourceId: string) {
    await mutateNotebook((prev) => ({
      ...prev,
      sources: prev.sources.filter((s) => s.id !== sourceId),
    }));
  }

  function startRoadmapFlow(confirmRegenerate = false) {
    if (buildingRoadmap) return;
    if (confirmRegenerate && totalCp > 0) {
      setShowRegenerateConfirm(true);
      return;
    }
    setShowPretest(true);
  }

  async function buildRoadmap(diagnostic?: DiagnosticProfile) {
    if (buildingRoadmap) return;
    setShowPretest(false);

    const sections = readySources.flatMap((src) =>
      src.sections.map((sec) => ({
        id: sec.id,
        sourceName: src.name,
        title: sec.title,
        content: sec.content,
      })),
    );
    if (sections.length === 0) return;

    setBuildingRoadmap(true);
    setRoadmapErr("");
    try {
      const headers = await aiHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/ai/syllabus", {
        method: "POST",
        headers,
        body: JSON.stringify({ language: notebook.language, sections, diagnostic }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRoadmapErr(body.error || t("common.error"));
        return;
      }

      const modules: LocalModule[] = [];
      const checkpoints: LocalCheckpoint[] = [];
      let globalIdx = 0;
      const now = Number(body.generatedAt || 0);

      for (let mi = 0; mi < (body.modules || []).length; mi++) {
        const m = body.modules[mi];
        const modId = clientId();
        modules.push({
          id: modId,
          idx: mi,
          title: m.title,
          summary: m.summary || "",
        });
        for (const cp of m.checkpoints || []) {
          const isPreMastered = Boolean(diagnostic && cp.preMastered);
          checkpoints.push({
            id: clientId(),
            moduleId: modId,
            idx: globalIdx++,
            title: cp.title,
            objective: cp.objective,
            keyPoints: cp.keyPoints || [],
            sectionIds: cp.sectionIds || [],
            sealedMastery: cp.sealedMastery || "",
            status: isPreMastered ? "mastered" : "pending",
            attempts: 0,
            masteredAt: isPreMastered ? now : null,
          });
        }
      }

      const frontier = getFrontierCheckpoint(
        checkpoints.map((c) => ({ id: c.id, idx: c.idx, status: c.status as StoredCheckpointStatus })),
      );
      const firstActiveId = frontier?.id ?? checkpoints[0]?.id ?? null;
      const isDefaultTitle =
        notebook.title === "Untitled notebook" || notebook.title === "สมุดไม่มีชื่อ";

      const pretestMsg: ChatMessage | null = diagnostic
        ? {
            id: clientId(),
            notebookId: notebook.id,
            checkpointId: firstActiveId,
            role: "system",
            kind: "event",
            content:
              notebook.language === "th"
                ? `ผลแบบทดสอบก่อนเรียน: ${diagnostic.score}/${diagnostic.total} — ปรับแผนการเรียนให้เหมาะกับพื้นฐานของคุณแล้ว`
                : `Pre-test complete (${diagnostic.score}/${diagnostic.total}) — your roadmap has been tailored to your current level.`,
            meta: { event: "pretest", score: diagnostic.score, total: diagnostic.total },
            createdAt: now,
          }
        : null;

      await mutateNotebook((prev) => ({
        ...prev,
        title: isDefaultTitle && body.suggestedTitle ? body.suggestedTitle : prev.title,
        syllabusStatus: "ready",
        syllabusError: null,
        pretestResult: diagnostic
          ? {
              score: diagnostic.score,
              total: diagnostic.total,
              masteredTopics: diagnostic.masteredTopics,
              weakTopics: diagnostic.weakTopics,
              completedAt: now,
            }
          : null,
        finalTestResult: null,
        modules,
        checkpoints,
        activeCheckpointId: firstActiveId,
        activeCheck: null,
        messages: pretestMsg ? [...prev.messages, pretestMsg] : prev.messages,
      }));
    } catch (e) {
      setRoadmapErr((e as Error)?.message || t("common.error"));
    } finally {
      setBuildingRoadmap(false);
    }
  }

  async function onCheckpointClick(cp: LocalCheckpoint) {
    const visual = getVisualState(
      { id: cp.id, idx: cp.idx, status: cp.status as StoredCheckpointStatus },
      minimalCheckpoints,
    );

    if (visual === "locked") {
      setTestOutTarget(cp);
      return;
    }

    await mutateNotebook((prev) => ({ ...prev, activeCheckpointId: cp.id }));
    if (visual === "mastered") {
      triggerChat({ action: "review", checkpointId: cp.id });
    }
  }

  async function handleFinalTestFinished(res: LocalFinalTestResult) {
    const sysMsg: ChatMessage = {
      id: clientId(),
      notebookId: notebook.id,
      checkpointId: null,
      role: "system",
      kind: "event",
      content: res.passed
        ? notebook.language === "th"
          ? `🏆 ผ่าน Final Test แล้ว! (${res.score}/${res.total} · ${res.percentage}%)`
          : `🏆 Passed Final Mastery Test! (${res.score}/${res.total} · ${res.percentage}%)`
        : notebook.language === "th"
          ? `ทำ Final Test ได้ ${res.score}/${res.total} (${res.percentage}%) — ทบทวนจุดที่พลาดแล้วลองใหม่ได้เลย`
          : `Final Mastery Test score: ${res.score}/${res.total} (${res.percentage}%) — review weak areas and try again.`,
      meta: { event: "final_test", passed: res.passed, score: res.score, total: res.total },
      createdAt: res.completedAt,
    };

    await mutateNotebook((prev) => ({
      ...prev,
      finalTestResult: res,
      messages: [...prev.messages, sysMsg],
    }));
  }

  async function handleReviewFromFinal(checkpointId: string) {
    setShowFinalTest(false);
    await mutateNotebook((prev) => ({ ...prev, activeCheckpointId: checkpointId }));
    triggerChat({ action: "review", checkpointId });
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Sources section */}
      <div className="border-b border-line shrink-0">
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSourcesOpen((v) => !v)}
            className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted hover:text-ink cursor-pointer"
          >
            {sourcesOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            <span>{t("panel.sources")}</span>
            <span className="px-1.5 py-0.5 rounded-full bg-panel-2 text-[11px] font-medium text-ink">
              {notebook.sources.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="h-8 px-2.5 rounded-full bg-accent-soft text-accent text-xs font-medium inline-flex items-center gap-1 hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t("sources.add")}</span>
          </button>
        </div>

        {sourcesOpen && (
          <div className="px-3 pb-3 max-h-48 overflow-y-auto scroll-thin space-y-1.5">
            {notebook.sources.length === 0 ? (
              <p className="text-xs text-muted px-1 py-2 leading-relaxed">{t("sources.empty")}</p>
            ) : (
              notebook.sources.map((src) => (
                <div
                  key={src.id}
                  className="group flex items-center gap-2 px-2.5 py-2 rounded-xl bg-bg hover:bg-panel-2 transition-colors"
                >
                  <FileText className="w-4 h-4 text-accent shrink-0" />
                  <button
                    type="button"
                    onClick={() => setViewingSource(src)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <p className="text-xs font-medium text-ink truncate">{src.name}</p>
                    <p className="text-[11px] text-ok">{t(`sources.status.${src.status}`)}</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => void deleteSource(src.id)}
                    title={t("sources.remove")}
                    className="w-8 h-8 rounded-lg hover:bg-bad-soft flex items-center justify-center text-muted hover:text-bad cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Learning Roadmap section */}
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="px-3.5 py-2.5 border-b border-line flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">{t("roadmap.title")}</h2>
            {totalCp > 0 && (
              <p className="text-[11px] text-ink font-medium mt-0.5">
                {t("roadmap.progress", { done: masteredCp, total: totalCp })}
              </p>
            )}
          </div>

          {readySources.length > 0 && totalCp > 0 && (
            <button
              type="button"
              onClick={() => startRoadmapFlow(true)}
              disabled={buildingRoadmap}
              title={t("roadmap.regenerate")}
              className="w-8 h-8 rounded-full hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${buildingRoadmap ? "animate-spin" : ""}`} />
            </button>
          )}
        </div>

        {totalCp > 0 && (
          <div className="px-3.5 pt-2 shrink-0">
            <div className="h-1.5 rounded-full bg-panel-2 overflow-hidden">
              <div className="h-full rounded-full bg-ok transition-all duration-500" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto scroll-thin p-3 space-y-4">
          {roadmapErr && <p className="text-xs text-bad bg-bad-soft px-3 py-2 rounded-xl">{roadmapErr}</p>}

          {buildingRoadmap ? (
            <div className="py-10 flex flex-col items-center gap-3 text-center">
              <Loader2 className="w-6 h-6 text-accent animate-spin" />
              <p className="text-xs font-medium text-ink">{t("roadmap.generating")}</p>
            </div>
          ) : totalCp === 0 ? (
            <div className="py-8 px-2 text-center space-y-4">
              <p className="text-xs text-muted leading-relaxed">{t("roadmap.empty")}</p>
              {readySources.length > 0 && (
                <button
                  type="button"
                  onClick={() => startRoadmapFlow(false)}
                  className="h-10 px-4 rounded-full bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-xs hover:opacity-95 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t("roadmap.generate")}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {notebook.modules.map((mod) => {
                const cps = notebook.checkpoints.filter((c) => c.moduleId === mod.id);
                return (
                  <div key={mod.id} className="space-y-1.5">
                    <div className="px-1">
                      <h3 className="text-xs font-semibold text-ink">{mod.title}</h3>
                      {mod.summary && <p className="text-[11px] text-muted line-clamp-2">{mod.summary}</p>}
                    </div>

                    <div className="space-y-1">
                      {cps.map((cp) => {
                        const visual = getVisualState(
                          { id: cp.id, idx: cp.idx, status: cp.status as StoredCheckpointStatus },
                          minimalCheckpoints,
                        );
                        const isSelected = notebook.activeCheckpointId === cp.id;

                        return (
                          <button
                            key={cp.id}
                            type="button"
                            onClick={() => void onCheckpointClick(cp)}
                            className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-start gap-2.5 cursor-pointer ${
                              isSelected
                                ? "bg-accent-soft/60 border-accent/50"
                                : visual === "locked"
                                  ? "bg-bg/60 border-transparent opacity-70 hover:opacity-100 hover:bg-panel-2"
                                  : "bg-bg border-transparent hover:bg-panel-2"
                            }`}
                          >
                            <span className="mt-0.5 shrink-0">
                              {visual === "mastered" && <CheckCircle2 className="w-4 h-4 text-ok" />}
                              {visual === "current" && <Play className="w-4 h-4 text-accent fill-accent" />}
                              {visual === "skipped" && <AlertTriangle className="w-4 h-4 text-warn" />}
                              {visual === "locked" && <Lock className="w-4 h-4 text-muted" />}
                            </span>
                            <span className="flex-1 min-w-0">
                              <span className="block text-xs font-medium text-ink leading-snug">
                                {cp.idx + 1}. {cp.title}
                              </span>
                              <span className="block text-[11px] text-muted mt-0.5 line-clamp-1">
                                {t(`roadmap.status.${visual}`)}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Final Mastery Test milestone card at the end of the roadmap */}
              <div className="pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => setShowFinalTest(true)}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-start gap-3 cursor-pointer ${
                    finalRes?.passed
                      ? "bg-ok-soft/50 border-ok/35 hover:bg-ok-soft/80"
                      : finalUnlocked
                        ? "bg-accent-soft/50 border-accent/40 hover:bg-accent-soft/80"
                        : "bg-bg/70 border-dashed border-line hover:border-accent/40 hover:bg-panel-2"
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                      finalRes?.passed
                        ? "bg-ok text-white"
                        : finalUnlocked
                          ? "bg-accent text-white"
                          : "bg-panel-2 text-muted"
                    }`}
                  >
                    {finalRes?.passed ? (
                      <Trophy className="w-4 h-4" />
                    ) : finalUnlocked ? (
                      <Trophy className="w-4 h-4" />
                    ) : (
                      <Lock className="w-4 h-4" />
                    )}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-semibold text-ink">{t("final.title")}</span>
                    <span className="block text-[11px] text-muted mt-0.5 leading-snug">
                      {finalRes?.passed
                        ? t("final.passed", {
                            score: finalRes.score,
                            total: finalRes.total,
                            pct: finalRes.percentage,
                          })
                        : finalRes
                          ? t("final.failed", {
                              score: finalRes.score,
                              total: finalRes.total,
                              pct: finalRes.percentage,
                            })
                          : finalUnlocked
                            ? t("final.ready")
                            : t("final.locked")}
                    </span>
                    <span className="inline-block mt-1.5 text-[11px] font-semibold text-accent">
                      {finalRes ? t("final.retake") : finalUnlocked ? t("final.start") : t("final.challengeEarly")} →
                    </span>
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {showAdd && <AddSourceModal onClose={() => setShowAdd(false)} onAdded={addSource} />}
      {viewingSource && <SourceViewerModal source={viewingSource} onClose={() => setViewingSource(null)} />}
      {showPretest && (
        <PretestModal
          language={notebook.language}
          sections={readySources.flatMap((src) =>
            src.sections.map((sec) => ({
              id: sec.id,
              sourceName: src.name,
              title: sec.title,
              content: sec.content,
            })),
          )}
          onClose={() => setShowPretest(false)}
          onSkipPretest={() => void buildRoadmap(undefined)}
          onComplete={(diag) => void buildRoadmap(diag)}
        />
      )}

      {showFinalTest && (
        <FinalTestModal
          notebookTitle={notebook.title}
          language={notebook.language}
          checkpoints={notebook.checkpoints}
          sections={readySources.flatMap((s) => s.sections).map((s) => ({ title: s.title, content: s.content }))}
          onClose={() => setShowFinalTest(false)}
          onFinished={handleFinalTestFinished}
          onReviewCheckpoint={(cpId) => void handleReviewFromFinal(cpId)}
        />
      )}

      {showRegenerateConfirm && (
        <ConfirmModal
          title={t("roadmap.regenerate")}
          message={t("roadmap.regenerateConfirm")}
          confirmLabel={t("common.confirm")}
          cancelLabel={t("common.cancel")}
          tone="accent"
          onCancel={() => setShowRegenerateConfirm(false)}
          onConfirm={() => {
            setShowRegenerateConfirm(false);
            setShowPretest(true);
          }}
        />
      )}

      {testOutTarget && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setTestOutTarget(null);
          }}
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-panel border border-line shadow-xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-ink truncate">{testOutTarget.title}</h3>
                <p className="text-xs text-muted">{t("roadmap.status.locked")}</p>
              </div>
            </div>
            <div className="text-xs text-muted leading-relaxed">
              <Markdown content={testOutTarget.objective} inline />
            </div>
            <p className="text-xs text-ink bg-panel-2 rounded-xl px-3 py-2.5">{t("roadmap.testOutHint")}</p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTestOutTarget(null)}
                className="h-10 px-4 rounded-xl text-xs font-medium text-muted hover:bg-panel-2 cursor-pointer"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  const cp = testOutTarget;
                  setTestOutTarget(null);
                  triggerChat({ action: "testout", checkpointId: cp.id });
                }}
                className="h-10 px-4 rounded-xl bg-accent text-white text-xs font-medium hover:opacity-95 cursor-pointer"
              >
                {t("roadmap.testOut")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
