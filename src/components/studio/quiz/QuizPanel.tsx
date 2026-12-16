"use client";

import { useState } from "react";
import {
  Sparkles,
  Loader2,
  CheckCircle2,
  XCircle,
  RotateCcw,
  ArrowRight,
  ArrowLeft,
  PenTool,
  CheckSquare,
  Square,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Markdown } from "@/components/ui/Markdown";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { aiHeaders } from "@/lib/local/aiFetch";
import { clientId } from "@/lib/local/db";
import type { LocalQuiz, LocalQuizAttempt } from "@/lib/local/types";
import type { ChatMessage } from "@/lib/types";
import { QuizScratchpad, type ScratchStroke } from "./QuizScratchpad";

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

export function QuizPanel() {
  const { t, locale } = useI18n();
  const { notebook, mutateNotebook } = useWorkspace();

  const [generating, setGenerating] = useState(false);
  const [scope, setScope] = useState<"checkpoint" | "module" | "all">("all");
  const [count, setCount] = useState(5);
  const [selectedCpIds, setSelectedCpIds] = useState<string[]>([]);
  const [useCustomPick, setUseCustomPick] = useState(false);
  const [error, setError] = useState("");

  const [activeQuiz, setActiveQuiz] = useState<LocalQuiz | null>(null);
  const [qIdx, setQIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [showScratch, setShowScratch] = useState(false);
  const [scratchByQ, setScratchByQ] = useState<Record<string, ScratchStroke[]>>({});
  const [submitting, setSubmitting] = useState(false);
  const [finishedAttempt, setFinishedAttempt] = useState<LocalQuizAttempt | null>(null);

  const quizzes = [...notebook.quizzes].sort((a, b) => b.createdAt - a.createdAt);
  const attempts = [...notebook.quizAttempts].sort((a, b) => b.createdAt - a.createdAt);

  function startQuiz(q: LocalQuiz) {
    setActiveQuiz(q);
    setQIdx(0);
    setAnswers({});
    setRevealed({});
    setScratchByQ({});
    setFinishedAttempt(null);
  }

  function togglePickCp(id: string) {
    setUseCustomPick(true);
    setSelectedCpIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function generateQuiz() {
    if (generating) return;
    setGenerating(true);
    setError("");
    try {
      const activeCp =
        notebook.checkpoints.find((c) => c.id === notebook.activeCheckpointId) ?? notebook.checkpoints[0] ?? null;

      let scopedCps = notebook.checkpoints;
      if (useCustomPick && selectedCpIds.length > 0) {
        const picked = new Set(selectedCpIds);
        scopedCps = notebook.checkpoints.filter((c) => picked.has(c.id));
      } else if (scope === "checkpoint" && activeCp) {
        scopedCps = [activeCp];
      } else if (scope === "module" && activeCp) {
        scopedCps = notebook.checkpoints.filter((c) => c.moduleId === activeCp.moduleId);
      }

      const sectionIds = new Set(scopedCps.flatMap((c) => c.sectionIds));
      const allSections = notebook.sources.flatMap((s) => s.sections);
      const relevant = sectionIds.size > 0 ? allSections.filter((s) => sectionIds.has(s.id)) : allSections;

      const headers = await aiHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/ai/quiz", {
        method: "POST",
        headers,
        body: JSON.stringify({
          language: notebook.language,
          scope,
          count,
          checkpoints: scopedCps.map((c) => ({
            id: c.id,
            title: c.title,
            objective: c.objective,
            keyPoints: c.keyPoints,
            status: c.status,
          })),
          sections: relevant.map((s) => ({ title: s.title, content: s.content })),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || t("common.error"));
        return;
      }
      const quiz = body.quiz as LocalQuiz;
      await mutateNotebook((prev) => ({
        ...prev,
        quizzes: [quiz, ...prev.quizzes],
      }));
      startQuiz(quiz);
    } finally {
      setGenerating(false);
    }
  }

  async function finishQuiz() {
    if (!activeQuiz || submitting) return;
    setSubmitting(true);
    try {
      const gradedMap = new Map<string, boolean>();
      const shortToGrade: { id: string; question: string; expected: string; actual: string }[] = [];

      for (const q of activeQuiz.questions) {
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

      const gradedAnswers = activeQuiz.questions.map((q) => ({
        questionId: q.id,
        answer: answers[q.id] || "",
        correct: Boolean(gradedMap.get(q.id)),
      }));
      const score = gradedAnswers.filter((a) => a.correct).length;
      const total = activeQuiz.questions.length;
      const weakSet = new Set<string>();
      for (const q of activeQuiz.questions) {
        if (!gradedMap.get(q.id) && q.checkpointId) weakSet.add(q.checkpointId);
      }

      const attempt: LocalQuizAttempt = {
        id: clientId(),
        quizId: activeQuiz.id,
        answers: gradedAnswers,
        score,
        total,
        weakCheckpointIds: [...weakSet],
        createdAt: Date.now(),
      };

      const weakNames = notebook.checkpoints.filter((c) => weakSet.has(c.id)).map((c) => c.title);
      const sysMsg: ChatMessage | null =
        weakNames.length > 0
          ? {
              id: clientId(),
              notebookId: notebook.id,
              checkpointId: null,
              role: "system",
              kind: "event",
              content: `Quiz completed (${score}/${total}). Areas to review: ${weakNames.join(", ")}.`,
              meta: { event: "quiz_result", score, total },
              createdAt: Date.now(),
            }
          : null;

      await mutateNotebook((prev) => ({
        ...prev,
        quizAttempts: [attempt, ...prev.quizAttempts],
        messages: sysMsg ? [...prev.messages, sysMsg] : prev.messages,
      }));
      setFinishedAttempt(attempt);
    } finally {
      setSubmitting(false);
    }
  }

  if (activeQuiz && finishedAttempt) {
    const weakCps = notebook.checkpoints.filter((c) => finishedAttempt.weakCheckpointIds.includes(c.id));
    return (
      <div className="p-4 space-y-4">
        <div className="rounded-3xl bg-accent-soft/40 border border-accent/25 p-5 text-center space-y-2">
          <h3 className="text-base font-semibold text-ink">{activeQuiz.title}</h3>
          <p className="text-2xl font-bold text-accent">
            {t("quiz.score", { score: finishedAttempt.score, total: finishedAttempt.total })}
          </p>
          {weakCps.length > 0 && (
            <div className="pt-2 text-xs text-muted">
              <span className="font-medium text-ink">{t("quiz.weak")} </span>
              {weakCps.map((c) => c.title).join(", ")}
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          {activeQuiz.questions.map((q, i) => {
            const rec = finishedAttempt.answers.find((a) => a.questionId === q.id);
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

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => startQuiz(activeQuiz)}
            className="flex-1 h-10 rounded-xl bg-panel-2 text-ink text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t("quiz.retake")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveQuiz(null);
              setFinishedAttempt(null);
            }}
            className="flex-1 h-10 rounded-xl bg-accent text-white text-xs font-medium cursor-pointer"
          >
            {t("common.back")}
          </button>
        </div>
      </div>
    );
  }

  if (activeQuiz) {
    const q = activeQuiz.questions[qIdx];
    const userVal = answers[q.id] || "";
    const isRevealed = Boolean(revealed[q.id]);
    const isLast = qIdx === activeQuiz.questions.length - 1;
    const isMcqCorrect =
      q.type === "mcq" && userVal.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
    const allAnswered = activeQuiz.questions.every((item) => Boolean((answers[item.id] || "").trim()));

    return (
      <div className="p-4 space-y-4">
        {/* Quiz top bar with Scratchpad toggle */}
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          <span className="font-medium text-ink truncate">{activeQuiz.title}</span>
          <div className="flex items-center gap-2 shrink-0">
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
            <button type="button" onClick={() => setActiveQuiz(null)} className="text-muted hover:text-ink cursor-pointer">
              {t("common.close")}
            </button>
          </div>
        </div>

        {/* NotebookLM-style clickable question item selector (1, 2, 3, ...) */}
        <div className="flex items-center gap-1.5 overflow-x-auto scroll-thin pb-0.5">
          {activeQuiz.questions.map((item, idx) => {
            const ans = (answers[item.id] || "").trim();
            const rev = Boolean(revealed[item.id]);
            const ok =
              rev &&
              item.type === "mcq" &&
              ans.toLowerCase() === item.correctAnswer.trim().toLowerCase();
            const wrong = rev && item.type === "mcq" && !ok;
            const current = idx === qIdx;

            let pillCls = "bg-panel-2 text-muted border-transparent hover:text-ink";
            if (ok) pillCls = "bg-ok-soft text-ok border-ok/40";
            else if (wrong) pillCls = "bg-bad-soft text-bad border-bad/40";
            else if (ans) pillCls = "bg-accent-soft/70 text-accent border-accent/30";

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setQIdx(idx)}
                className={`min-w-[34px] h-8 px-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer shrink-0 ${pillCls} ${
                  current ? "ring-2 ring-accent ring-offset-1 ring-offset-panel" : ""
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>

        {/* Question box */}
        <div className="rounded-2xl bg-bg border border-line p-4 text-sm text-ink">
          <Markdown content={q.question} />
        </div>

        {/* Built-in Apple Pencil Scratchpad right inside the quiz */}
        {showScratch && (
          <QuizScratchpad
            strokes={scratchByQ[q.id] || []}
            onChange={(next) => setScratchByQ((prev) => ({ ...prev, [q.id]: next }))}
          />
        )}

        {/* Answer choices / short input */}
        {q.type === "mcq" && q.options ? (
          <div className="space-y-2">
            {q.options.map((opt, i) => {
              const selected = userVal === opt;
              const isAnswer = opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
              let cls = "bg-panel border-line hover:border-accent/50";
              if (isRevealed) {
                if (isAnswer) cls = "bg-ok-soft border-ok text-ok";
                else if (selected) cls = "bg-bad-soft border-bad text-bad";
              } else if (selected) {
                cls = "bg-accent-soft/60 border-accent text-accent";
              }
              return (
                <button
                  key={i}
                  type="button"
                  disabled={isRevealed}
                  onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                  className={`w-full text-left px-3.5 py-3 rounded-2xl border text-xs sm:text-sm transition-colors cursor-pointer ${cls}`}
                >
                  <Markdown content={opt} />
                </button>
              );
            })}
          </div>
        ) : (
          <textarea
            value={userVal}
            disabled={isRevealed}
            onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
            placeholder={t("quiz.typeAnswer")}
            rows={3}
            className="w-full p-3 rounded-2xl bg-panel-2 border border-transparent focus:border-accent focus:bg-panel outline-none text-sm resize-none"
          />
        )}

        {isRevealed && (
          <div
            className={`rounded-2xl border p-3.5 text-xs space-y-1 ${
              q.type === "mcq"
                ? isMcqCorrect
                  ? "bg-ok-soft/50 border-ok/30 text-ok"
                  : "bg-bad-soft/50 border-bad/30 text-bad"
                : "bg-accent-soft/35 border-accent/30 text-ink"
            }`}
          >
            {q.type === "mcq" && (
              <p className="font-semibold">{isMcqCorrect ? t("quiz.correct") : t("quiz.incorrect")}</p>
            )}
            {q.type === "short" && (
              <p className="font-semibold text-ink">
                Reference answer: <Markdown content={q.correctAnswer} inline />
              </p>
            )}
            <div className="text-ink/90">
              <Markdown content={q.explanation} />
            </div>
          </div>
        )}

        {/* Prev / Check / Next / Finish controls */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={qIdx === 0}
            onClick={() => setQIdx((i) => Math.max(0, i - 1))}
            className="h-10 px-3.5 rounded-xl bg-panel-2 text-ink text-xs font-medium inline-flex items-center gap-1 disabled:opacity-35 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{locale === "th" ? "ก่อนหน้า" : "Prev"}</span>
          </button>

          <div className="flex items-center gap-2">
            {!isRevealed && (
              <button
                type="button"
                disabled={!userVal.trim()}
                onClick={() => setRevealed((prev) => ({ ...prev, [q.id]: true }))}
                className="h-10 px-4 rounded-xl bg-accent text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
              >
                {t("quiz.submit")}
              </button>
            )}
            {!isLast && (
              <button
                type="button"
                onClick={() => setQIdx((i) => Math.min(activeQuiz.questions.length - 1, i + 1))}
                className="h-10 px-4 rounded-xl bg-panel-2 hover:bg-accent-soft text-ink text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{t("quiz.next")}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {(isLast || allAnswered) && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void finishQuiz()}
                className="h-10 px-4 rounded-xl bg-ok text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{t("quiz.finish")}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 space-y-5">
      <div className="rounded-2xl border border-line bg-bg p-4 space-y-3">
        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-muted">{t("quiz.scope")}</label>
          <div className="grid grid-cols-3 gap-1.5">
            {(["checkpoint", "module", "all"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setScope(s);
                  setUseCustomPick(false);
                }}
                className={`h-9 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                  !useCustomPick && scope === s
                    ? "bg-accent text-white"
                    : "bg-panel border border-line text-muted hover:text-ink"
                }`}
              >
                {t(`quiz.scope.${s}`)}
              </button>
            ))}
          </div>
        </div>

        {/* NotebookLM-style topic/checkpoint item selector */}
        {notebook.checkpoints.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold uppercase tracking-wider text-muted">
                {locale === "th" ? "หรือเลือกหัวข้อเอง" : "Or select specific topics"}
              </span>
              {useCustomPick && selectedCpIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCpIds([]);
                    setUseCustomPick(false);
                  }}
                  className="text-accent hover:underline cursor-pointer"
                >
                  {locale === "th" ? "ล้างที่เลือก" : "Clear"} ({selectedCpIds.length})
                </button>
              )}
            </div>
            <div className="max-h-32 overflow-y-auto scroll-thin space-y-1 pr-1">
              {notebook.checkpoints.map((cp) => {
                const checked = useCustomPick && selectedCpIds.includes(cp.id);
                return (
                  <button
                    key={cp.id}
                    type="button"
                    onClick={() => togglePickCp(cp.id)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer ${
                      checked ? "bg-accent-soft/60 text-accent font-medium" : "bg-panel hover:bg-panel-2 text-ink"
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="w-3.5 h-3.5 shrink-0 text-accent" />
                    ) : (
                      <Square className="w-3.5 h-3.5 shrink-0 text-muted" />
                    )}
                    <span className="truncate">
                      {cp.idx + 1}. {cp.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted">{t("quiz.count")}</span>
          <div className="inline-flex gap-1.5">
            {[5, 8, 10].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setCount(n)}
                className={`w-9 h-8 rounded-lg text-xs font-medium cursor-pointer ${
                  count === n ? "bg-accent-soft text-accent" : "bg-panel border border-line text-muted"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void generateQuiz()}
          disabled={generating}
          className="w-full h-11 rounded-xl bg-accent text-white text-xs font-medium inline-flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50 cursor-pointer"
        >
          {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>{generating ? t("quiz.generating") : t("quiz.generate")}</span>
        </button>

        {error && <p className="text-xs text-bad">{error}</p>}
      </div>

      {quizzes.length === 0 ? (
        <p className="text-xs text-muted text-center py-4">{t("quiz.empty")}</p>
      ) : (
        <div className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted px-1">{t("quiz.history")}</h3>
          {quizzes.map((q) => {
            const last = attempts.find((a) => a.quizId === q.id);
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => startQuiz(q)}
                className="w-full text-left rounded-2xl border border-line bg-bg hover:border-accent/40 p-3.5 flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink truncate">{q.title}</p>
                  <p className="text-[11px] text-muted">{q.questions.length} questions</p>
                </div>
                {last && (
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-accent-soft text-accent shrink-0">
                    {last.score}/{last.total}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
