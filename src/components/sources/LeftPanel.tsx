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
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { getVisualState, type StoredCheckpointStatus } from "@/lib/tutor/state";
import type { PublicCheckpoint, SourceItem } from "@/lib/types";
import { AddSourceModal } from "./AddSourceModal";
import { SourceViewerModal } from "./SourceViewerModal";

export function LeftPanel() {
  const { t } = useI18n();
  const { data, refresh, triggerChat } = useWorkspace();
  const [showAdd, setShowAdd] = useState(false);
  const [viewingSource, setViewingSource] = useState<SourceItem | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const [buildingRoadmap, setBuildingRoadmap] = useState(false);
  const [roadmapErr, setRoadmapErr] = useState("");
  const [testOutTarget, setTestOutTarget] = useState<PublicCheckpoint | null>(null);

  const readySources = data.sources.filter((s) => s.status === "ready");
  const totalCp = data.checkpoints.length;
  const masteredCp = data.checkpoints.filter((c) => c.status === "mastered").length;
  const progressPct = totalCp > 0 ? Math.round((masteredCp / totalCp) * 100) : 0;

  const minimalCheckpoints = data.checkpoints.map((c) => ({
    id: c.id,
    idx: c.idx,
    status: c.status as StoredCheckpointStatus,
  }));

  async function retrySource(sourceId: string) {
    await fetch(`/api/notebooks/${data.notebook.id}/sources/${sourceId}`, { method: "POST" });
    await refresh();
  }

  async function deleteSource(sourceId: string) {
    await fetch(`/api/notebooks/${data.notebook.id}/sources/${sourceId}`, { method: "DELETE" });
    await refresh();
  }

  async function buildRoadmap(confirmRegenerate = false) {
    if (buildingRoadmap) return;
    if (confirmRegenerate && totalCp > 0 && !window.confirm(t("roadmap.regenerateConfirm"))) return;
    setBuildingRoadmap(true);
    setRoadmapErr("");
    try {
      const res = await fetch(`/api/notebooks/${data.notebook.id}/syllabus`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRoadmapErr(body.error || t("common.error"));
      }
      await refresh();
    } catch (e) {
      setRoadmapErr((e as Error)?.message || t("common.error"));
    } finally {
      setBuildingRoadmap(false);
    }
  }

  async function onCheckpointClick(cp: PublicCheckpoint) {
    const visual = getVisualState(
      { id: cp.id, idx: cp.idx, status: cp.status as StoredCheckpointStatus },
      minimalCheckpoints,
    );

    if (visual === "locked") {
      setTestOutTarget(cp);
      return;
    }

    // Select checkpoint on server and switch mobile view to chat
    const res = await fetch(`/api/notebooks/${data.notebook.id}/checkpoints/${cp.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "select" }),
    });
    if (res.ok) {
      await refresh();
      if (visual === "mastered") {
        triggerChat({ action: "review", checkpointId: cp.id });
      }
    }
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
              {data.sources.length}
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
            {data.sources.length === 0 ? (
              <p className="text-xs text-muted px-1 py-2 leading-relaxed">{t("sources.empty")}</p>
            ) : (
              data.sources.map((src) => (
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
                    <p className="text-[11px] text-muted flex items-center gap-1">
                      {src.status === "processing" && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span
                        className={
                          src.status === "ready"
                            ? "text-ok"
                            : src.status === "error"
                              ? "text-bad"
                              : "text-muted"
                        }
                      >
                        {t(`sources.status.${src.status}`)}
                      </span>
                    </p>
                  </button>

                  {src.status === "error" && (
                    <button
                      type="button"
                      onClick={() => retrySource(src.id)}
                      title={t("common.retry")}
                      className="w-8 h-8 rounded-lg hover:bg-panel flex items-center justify-center text-muted hover:text-accent cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => deleteSource(src.id)}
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
              onClick={() => buildRoadmap(true)}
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
                  onClick={() => buildRoadmap(false)}
                  className="h-10 px-4 rounded-full bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-xs hover:opacity-95 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t("roadmap.generate")}</span>
                </button>
              )}
            </div>
          ) : (
            data.modules.map((mod) => {
              const cps = data.checkpoints.filter((c) => c.moduleId === mod.id);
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
                      const isSelected = data.notebook.activeCheckpointId === cp.id;

                      return (
                        <button
                          key={cp.id}
                          type="button"
                          onClick={() => onCheckpointClick(cp)}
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
            })
          )}
        </div>
      </div>

      {showAdd && (
        <AddSourceModal
          notebookId={data.notebook.id}
          onClose={() => setShowAdd(false)}
          onAdded={refresh}
        />
      )}

      {viewingSource && <SourceViewerModal source={viewingSource} onClose={() => setViewingSource(null)} />}

      {/* Test-out dialog for locked checkpoints */}
      {testOutTarget && (
        <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4">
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
            <p className="text-xs text-muted leading-relaxed">{testOutTarget.objective}</p>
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
