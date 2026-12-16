"use client";

import { useEffect, useState } from "react";
import {
  X,
  Trophy,
  Loader2,
  ArrowLeft,
  ArrowRight,
  PenTool,
  CheckCircle2,
  XCircle,
  RotateCcw,
  BookOpen,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Markdown } from "@/components/ui/Markdown";
import { QuizScratchpad, type ScratchStroke } from "@/components/studio/quiz/QuizScratchpad";
import { aiHeaders } from "@/lib/local/aiFetch";
import type { LocalCheckpoint, LocalFinalTestResult, LocalQuizQuestion } from "@/lib/local/types";
import type { TutorLanguage } from "@/lib/types";

const PASS_THRESHOLD = 80;

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

export function FinalTestModal({
  notebookTitle,
  language,
  checkpoints,
  sections,
  onClose,
  onFinished,
  onReviewCheckpoint,
}: {
  notebookTitle: string;
  language: TutorLanguage;
  checkpoints: LocalCheckpoint[];
  sections: { title: string; content: string }[];
  onClose: () => void;
  onFinished: (result: LocalFinalTestResult) => Promise<void>;
  onReviewCheckpoint: (checkpointId: string) => void;
}) {
  const { t, locale } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [examTitle, setExamTitle] = useState("");
  const [questions, setQuestions] = useState<LocalQuizQuestion[]>([]);
  const [qIdx, setQIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [showScratch, setShowScratch] = useState(false);
  const [scratchByQ, setScratchByQ] = useState<Record<string, ScratchStroke[]>>({});
  const [grading, setGrading] = useState(false);
  const [result, setResult] = useState<{
    summary: LocalFinalTestResult;
    graded: { questionId: string; answer: string; correct: boolean }[];
  } | null>(null);
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !grading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [grading, onClose]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const headers = await aiHeaders({ "Content-Type": "application/json" });
        const res = await fetch("/api/ai/final-test", {
          method: "POST",
          headers,
          body: JSON.stringify({
            language,
            notebookTitle,
            checkpoints: checkpoints.map((c) => ({
              id: c.id,
              title: c.title,
              objective: c.objective,
              keyPoints: c.keyPoints,
              status: c.status,
            })),
            sections,
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok || !Array.isArray(body.questions) || body.questions.length === 0) {
          setError(body.error || t("common.error"));
        } else {
          setExamTitle(body.title || t("final.title"));
          setQuestions(body.questions);
        }
      } catch (e) {
        if (active) setError((e as Error)?.message || t("common.error"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  function handleRetake() {
    setResult(null);
    setAnswers({});
    setScratchByQ({});
    setQIdx(0);
    setError("");
    setLoading(true);
    setRunId((n) => n + 1);
  }

  async function handleSubmitExam() {
    if (grading || questions.length === 0) return;
    setGrading(true);
    try {
      const gradedMap = new Map<string, boolean>();
      const shortToGrade: { id: string; question: string; expected: string; actual: string }[] = [];

      for (const q of questions) {
        const ans = (answers[q.id] || "").trim();
        if (!ans) {
          gradedMap.set(q.id, false);
        } else if (q.type === "mcq" || norm(ans) === norm(q.correctAnswer)) {
          gradedMap.set(q.id, norm(ans) === norm(q.correctAnswer));
        } else {
          shortToGrade.push({ id: q.id, question: q.question, expected: q.correctAnswer, actual: ans });
        }
      }

      if (shortToGrade.length > 0) {
        const headers = await aiHeaders({ "Content-Type": "application/json" });
        const res = await fetch("/api/ai/quiz/grade", {
          method: "POST",
          headers,
          body: JSON.stringify({ items: shortToGrade }),
        });
        if (res.ok) {
          const body = await res.json();
          for (const r of body.results || []) gradedMap.set(r.questionId, Boolean(r.correct));
        }
      }

      const graded = questions.map((q) => ({
        questionId: q.id,
        answer: answers[q.id] || "",
        correct: Boolean(gradedMap.get(q.id)),
      }));
      const score = graded.filter((g) => g.correct).length;
      const total = questions.length;
      const percentage = Math.round((score / total) * 100);
      const passed = percentage >= PASS_THRESHOLD;

      const weakSet = new Set<string>();
      for (const q of questions) {
        if (!gradedMap.get(q.id) && q.checkpointId) weakSet.add(q.checkpointId);
      }

      const summary: LocalFinalTestResult = {
        score,
        total,
        percentage,
        passed,
        weakCheckpointIds: [...weakSet],
        completedAt: Date.now(),
      };

      await onFinished(summary);
      setResult({ summary, graded });
    } finally {
      setGrading(false);
    }
  }

  const current = questions[qIdx];
  const answeredCount = questions.filter((q) => Boolean((answers[q.id] || "").trim())).length;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !grading) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[90dvh] rounded-3xl bg-panel border border-line shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink flex items-center gap-2">
              <Trophy className="w-4 h-4 text-warn shrink-0" />
              <span className="truncate">{examTitle || t("final.title")}</span>
            </h2>
            <p className="text-xs text-muted mt-0.5">{t("final.subtitle")}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!loading && !error && !result && (
              <button
                type="button"
                onClick={() => setShowScratch((v) => !v)}
                className={`h-8 px-2.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                  showScratch
                    ? "bg-accent text-white border-accent"
                    : "bg-panel-2 text-ink border-line hover:bg-accent-soft"
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>{locale === "th" ? "กระดาษทด" : "Scratchpad"}</span>
              </button>
            )}
            <button
              type="button"
              disabled={grading}
              onClick={onClose}
              className="w-9 h-9 rounded-full hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto scroll-thin p-5 space-y-4">
          {loading ? (
            <div className="py-14 flex flex-col items-center gap-3 text-center">
              <Loader2 className="w-7 h-7 text-accent animate-spin" />
              <p className="text-sm font-medium text-ink">{t("final.loading")}</p>
            </div>
          ) : error ? (
            <div className="py-6 space-y-4">
              <p className="text-xs text-bad bg-bad-soft px-3.5 py-2.5 rounded-xl">{error}</p>
              <button
                type="button"
                onClick={handleRetake}
                className="h-10 px-4 rounded-xl bg-accent text-white text-xs font-medium cursor-pointer"
              >
                {t("common.retry")}
              </button>
            </div>
          ) : result ? (
            <div className="space-y-5">
              {/* Pass / Fail score banner */}
              <div
                className={`rounded-3xl border p-5 text-center space-y-2 ${
                  result.summary.passed
                    ? "bg-ok-soft/60 border-ok/30 text-ok"
                    : "bg-warn-soft/60 border-warn/30 text-warn"
                }`}
              >
                <Trophy className="w-9 h-9 mx-auto" />
                <p className="text-base font-bold text-ink">
                  {result.summary.passed
                    ? t("final.passBanner", {
                        score: result.summary.score,
                        total: result.summary.total,
                        pct: result.summary.percentage,
                      })
                    : t("final.failBanner", {
                        score: result.summary.score,
                        total: result.summary.total,
                        pct: result.summary.percentage,
                      })}
                </p>
              </div>

              {/* Weak checkpoints to review */}
              {result.summary.weakCheckpointIds.length > 0 && (
                <div className="rounded-2xl border border-line bg-bg p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-ink">{t("final.reviewTopics")}</p>
                  <div className="space-y-1.5">
                    {checkpoints
                      .filter((c) => result.summary.weakCheckpointIds.includes(c.id))
                      .map((cp) => (
                        <div
                          key={cp.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-panel border border-line"
                        >
                          <span className="text-xs font-medium text-ink truncate">
                            {cp.idx + 1}. {cp.title}
                          </span>
                          <button
                            type="button"
                            onClick={() => onReviewCheckpoint(cp.id)}
                            className="h-7 px-2.5 rounded-lg bg-accent-soft text-accent text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <BookOpen className="w-3 h-3" />
                            <span>{t("final.reviewWithTutor")}</span>
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* Question-by-question review */}
              <div className="space-y-2.5">
                {questions.map((q, i) => {
                  const rec = result.graded.find((g) => g.questionId === q.id);
                  const ok = Boolean(rec?.correct);
                  return (
                    <div
                      key={q.id}
                      className={`rounded-2xl border p-3.5 space-y-1.5 text-xs ${
                        ok ? "bg-ok-soft/40 border-ok/25" : "bg-bad-soft/40 border-bad/25"
                      }`}
                    >
                      <div className="flex items-start gap-2 font-medium text-ink">
                        {ok ? (
                          <CheckCircle2 className="w-4 h-4 text-ok shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-bad shrink-0 mt-0.5" />
                        )}
                        <div className="flex-1">
                          <Markdown content={`${i + 1}. ${q.question}`} />
                        </div>
                      </div>
                      {!ok && (
                        <p className="text-ink pl-6">
                          <span className="text-muted">Answer: </span>
                          <strong className="font-semibold">
                            <Markdown content={q.correctAnswer} inline />
                          </strong>
                        </p>
                      )}
                      {q.explanation && (
                        <div className="text-muted pl-6">
                          <Markdown content={q.explanation} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleRetake}
                  className="flex-1 h-11 rounded-xl bg-panel-2 text-ink text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t("final.retake")}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 h-11 rounded-xl bg-accent text-white text-xs font-medium cursor-pointer"
                >
                  {t("common.close")}
                </button>
              </div>
            </div>
          ) : current ? (
            <div className="space-y-4">
              {/* Clickable numbered question pills */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 overflow-x-auto scroll-thin pb-0.5">
                  {questions.map((item, idx) => {
                    const answered = Boolean((answers[item.id] || "").trim());
                    const isCur = idx === qIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setQIdx(idx)}
                        className={`min-w-[34px] h-8 px-2 rounded-xl border text-xs font-semibold cursor-pointer shrink-0 transition-all ${
                          answered
                            ? "bg-accent-soft/75 text-accent border-accent/35"
                            : "bg-panel-2 text-muted border-transparent hover:text-ink"
                        } ${isCur ? "ring-2 ring-accent ring-offset-1 ring-offset-panel" : ""}`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
                <span className="text-[11px] text-muted shrink-0">
                  {answeredCount}/{questions.length}
                </span>
              </div>

              {/* Question */}
              <div className="rounded-2xl bg-bg border border-line p-4 text-sm text-ink">
                <Markdown content={current.question} />
              </div>

              {/* Optional Apple Pencil Scratchpad */}
              {showScratch && (
                <QuizScratchpad
                  strokes={scratchByQ[current.id] || []}
                  onChange={(next) => setScratchByQ((prev) => ({ ...prev, [current.id]: next }))}
                />
              )}

              {/* Answer options or short-answer */}
              {current.type === "mcq" && current.options ? (
                <div className="space-y-2">
                  {current.options.map((opt, i) => {
                    const selected = (answers[current.id] || "") === opt;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [current.id]: opt }))}
                        className={`w-full text-left px-4 py-3 rounded-2xl border text-xs sm:text-sm transition-colors cursor-pointer ${
                          selected
                            ? "bg-accent-soft/60 border-accent text-accent"
                            : "bg-panel border-line hover:border-accent/50 text-ink"
                        }`}
                      >
                        <Markdown content={opt} />
                      </button>
                    );
                  })}
                </div>
              ) : (
                <textarea
                  value={answers[current.id] || ""}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [current.id]: e.target.value }))}
                  placeholder={t("quiz.typeAnswer")}
                  rows={3}
                  className="w-full p-3.5 rounded-2xl bg-panel-2 border border-transparent focus:border-accent focus:bg-panel outline-none text-sm resize-none"
                />
              )}
            </div>
          ) : null}
        </div>

        {/* Footer navigation while taking exam */}
        {!loading && !error && !result && current && (
          <div className="px-5 py-3.5 border-t border-line bg-bg/60 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={qIdx === 0 || grading}
              onClick={() => setQIdx((i) => Math.max(0, i - 1))}
              className="h-10 px-3.5 rounded-xl bg-panel-2 text-ink text-xs font-medium inline-flex items-center gap-1 disabled:opacity-35 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{locale === "th" ? "ก่อนหน้า" : "Prev"}</span>
            </button>

            <div className="flex items-center gap-2">
              {qIdx < questions.length - 1 && (
                <button
                  type="button"
                  disabled={grading}
                  onClick={() => setQIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="h-10 px-4 rounded-xl bg-panel-2 hover:bg-accent-soft text-ink text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>{t("quiz.next")}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                disabled={grading || answeredCount === 0}
                onClick={() => void handleSubmitExam()}
                className="h-10 px-5 rounded-xl bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-45 cursor-pointer"
              >
                {grading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{grading ? t("final.grading") : t("final.submit")}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
