"use client";

import { useEffect, useState } from "react";
import { Sparkles, Loader2, CheckCircle2, XCircle, RotateCcw, ArrowRight } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Markdown } from "@/components/ui/Markdown";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";

interface QuizQuestion {
  id: string;
  type: "mcq" | "short";
  question: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  checkpointId?: string | null;
}

interface Quiz {
  id: string;
  scope: string;
  title: string;
  questions: QuizQuestion[];
  createdAt: number;
}

interface QuizAttempt {
  id: string;
  quizId: string;
  answers: { questionId: string; answer: string; correct: boolean }[];
  score: number;
  total: number;
  weakCheckpointIds: string[];
  createdAt: number;
}

export function QuizPanel() {
  const { t } = useI18n();
  const { data, refresh } = useWorkspace();

  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [attempts, setAttempts] = useState<QuizAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [scope, setScope] = useState<"checkpoint" | "module" | "all">("all");
  const [count, setCount] = useState(5);
  const [error, setError] = useState("");

  // Active quiz runner state
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null);
  const [qIdx, setQIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [finishedAttempt, setFinishedAttempt] = useState<QuizAttempt | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/notebooks/${data.notebook.id}/quizzes`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!active) return;
        if (body) {
          setQuizzes(body.quizzes || []);
          setAttempts(body.attempts || []);
        }
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [data.notebook.id]);

  function startQuiz(q: Quiz) {
    setActiveQuiz(q);
    setQIdx(0);
    setAnswers({});
    setRevealed({});
    setFinishedAttempt(null);
  }

  async function generateQuiz() {
    if (generating) return;
    setGenerating(true);
    setError("");
    try {
      const res = await fetch(`/api/notebooks/${data.notebook.id}/quizzes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, count }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || t("common.error"));
      } else if (body.quiz) {
        setQuizzes((prev) => [body.quiz, ...prev]);
        startQuiz(body.quiz);
      }
    } finally {
      setGenerating(false);
    }
  }

  async function finishQuiz() {
    if (!activeQuiz || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/notebooks/${data.notebook.id}/quizzes/${activeQuiz.id}/attempt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      if (res.ok) {
        const { attempt } = await res.json();
        setFinishedAttempt(attempt);
        setAttempts((prev) => [attempt, ...prev]);
        await refresh();
      }
    } finally {
      setSubmitting(false);
    }
  }

  // Results screen
  if (activeQuiz && finishedAttempt) {
    const weakCps = data.checkpoints.filter((c) => finishedAttempt.weakCheckpointIds.includes(c.id));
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
                    <strong>{q.correctAnswer}</strong>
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

  // Active question runner
  if (activeQuiz) {
    const q = activeQuiz.questions[qIdx];
    const userVal = answers[q.id] || "";
    const isRevealed = Boolean(revealed[q.id]);
    const isLast = qIdx === activeQuiz.questions.length - 1;
    const isMcqCorrect =
      q.type === "mcq" && userVal.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();

    return (
      <div className="p-4 space-y-4">
        <div className="flex items-center justify-between text-xs text-muted">
          <span className="font-medium text-ink truncate">{activeQuiz.title}</span>
          <button
            type="button"
            onClick={() => setActiveQuiz(null)}
            className="text-muted hover:text-ink cursor-pointer"
          >
            {t("common.close")}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-panel-2 overflow-hidden">
            <div
              className="h-full bg-accent transition-all"
              style={{ width: `${((qIdx + 1) / activeQuiz.questions.length) * 100}%` }}
            />
          </div>
          <span className="text-[11px] font-medium text-muted">
            {qIdx + 1}/{activeQuiz.questions.length}
          </span>
        </div>

        <div className="rounded-2xl bg-bg border border-line p-4 text-sm text-ink">
          <Markdown content={q.question} />
        </div>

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
              <p className="font-semibold text-ink">Reference answer: {q.correctAnswer}</p>
            )}
            <div className="text-ink/90">
              <Markdown content={q.explanation} />
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          {!isRevealed ? (
            <button
              type="button"
              disabled={!userVal.trim()}
              onClick={() => setRevealed((prev) => ({ ...prev, [q.id]: true }))}
              className="h-10 px-5 rounded-xl bg-accent text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
            >
              {t("quiz.submit")}
            </button>
          ) : isLast ? (
            <button
              type="button"
              disabled={submitting}
              onClick={finishQuiz}
              className="h-10 px-5 rounded-xl bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{t("quiz.finish")}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setQIdx((i) => i + 1)}
              className="h-10 px-5 rounded-xl bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>{t("quiz.next")}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }

  // Generator + History screen
  return (
    <div className="p-4 space-y-5">
      <div className="rounded-2xl border border-line bg-bg p-4 space-y-3">
        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            {t("quiz.scope")}
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {(["checkpoint", "module", "all"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setScope(s)}
                className={`h-9 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                  scope === s ? "bg-accent text-white" : "bg-panel border border-line text-muted hover:text-ink"
                }`}
              >
                {t(`quiz.scope.${s}`)}
              </button>
            ))}
          </div>
        </div>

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
          onClick={generateQuiz}
          disabled={generating}
          className="w-full h-11 rounded-xl bg-accent text-white text-xs font-medium inline-flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50 cursor-pointer"
        >
          {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>{generating ? t("quiz.generating") : t("quiz.generate")}</span>
        </button>

        {error && <p className="text-xs text-bad">{error}</p>}
      </div>

      {loading ? (
        <div className="py-8 flex justify-center">
          <Loader2 className="w-5 h-5 text-accent animate-spin" />
        </div>
      ) : quizzes.length === 0 ? (
        <p className="text-xs text-muted text-center py-4">{t("quiz.empty")}</p>
      ) : (
        <div className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted px-1">
            {t("quiz.history")}
          </h3>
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
