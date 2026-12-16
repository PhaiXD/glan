"use client";

import { useEffect, useState } from "react";
import { X, Loader2, Sparkles, ArrowRight, CheckCircle2, HelpCircle, SkipForward } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Markdown } from "@/components/ui/Markdown";
import { aiHeaders } from "@/lib/local/aiFetch";
import type { DiagnosticProfile } from "@/lib/gemini/syllabus";
import type { TutorLanguage } from "@/lib/types";

interface PretestQuestion {
  id: string;
  topic: string;
  difficulty: "basic" | "intermediate" | "advanced";
  question: string;
  options: string[];
  correctAnswer: string;
}

const UNSURE_SENTINEL = "__GLAN_UNSURE__";

export function PretestModal({
  language,
  sections,
  onClose,
  onSkipPretest,
  onComplete,
}: {
  language: TutorLanguage;
  sections: { id: string; sourceName: string; title: string; content: string }[];
  onClose: () => void;
  onSkipPretest: () => void;
  onComplete: (diagnostic: DiagnosticProfile) => void;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [questions, setQuestions] = useState<PretestQuestion[]>([]);
  const [qIdx, setQIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<DiagnosticProfile | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const headers = await aiHeaders({ "Content-Type": "application/json" });
        const res = await fetch("/api/ai/pretest", {
          method: "POST",
          headers,
          body: JSON.stringify({ language, sections }),
        });
        const body = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok || !Array.isArray(body.questions) || body.questions.length === 0) {
          setError(body.error || t("common.error"));
        } else {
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
  }, []);

  function finishQuestions(finalAnswers: Record<string, string>) {
    const details = questions.map((q) => {
      const picked = finalAnswers[q.id] || UNSURE_SENTINEL;
      const unsure = picked === UNSURE_SENTINEL;
      const correct = !unsure && picked.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
      return { topic: q.topic, difficulty: q.difficulty, correct, unsure };
    });

    const masteredTopics = [...new Set(details.filter((d) => d.correct).map((d) => d.topic))];
    const weakTopics = [...new Set(details.filter((d) => !d.correct).map((d) => d.topic))];
    const score = details.filter((d) => d.correct).length;

    setSummary({
      score,
      total: questions.length,
      masteredTopics,
      weakTopics,
      details,
    });
  }

  function pickAndAdvance(questionId: string, value: string) {
    const nextAnswers = { ...answers, [questionId]: value };
    setAnswers(nextAnswers);
    if (qIdx < questions.length - 1) {
      setQIdx((i) => i + 1);
    } else {
      finishQuestions(nextAnswers);
    }
  }

  const current = questions[qIdx];

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg max-h-[90dvh] rounded-3xl bg-panel border border-line shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">{t("pretest.title")}</span>
            </h2>
            <p className="text-xs text-muted mt-0.5">{t("pretest.subtitle")}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto scroll-thin p-5 space-y-4">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-3 text-center">
              <Loader2 className="w-7 h-7 text-accent animate-spin" />
              <p className="text-sm font-medium text-ink">{t("pretest.loading")}</p>
            </div>
          ) : error ? (
            <div className="space-y-4 py-4">
              <p className="text-xs text-bad bg-bad-soft px-3.5 py-2.5 rounded-xl">{error}</p>
              <button
                type="button"
                onClick={onSkipPretest}
                className="w-full h-11 rounded-xl bg-accent text-white text-sm font-medium cursor-pointer"
              >
                {t("pretest.skip")}
              </button>
            </div>
          ) : summary ? (
            <div className="space-y-5">
              <div className="rounded-3xl bg-accent-soft/40 border border-accent/25 p-5 text-center space-y-1.5">
                <CheckCircle2 className="w-8 h-8 text-accent mx-auto mb-1" />
                <p className="text-lg font-bold text-ink">
                  {t("pretest.score", { score: summary.score, total: summary.total })}
                </p>
              </div>

              {summary.masteredTopics.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-ok">{t("pretest.strong")}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {summary.masteredTopics.map((topic, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-1 rounded-full bg-ok-soft text-ok text-xs font-medium"
                      >
                        ✓ {topic}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {summary.weakTopics.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-accent">{t("pretest.focus")}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {summary.weakTopics.map((topic, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-1 rounded-full bg-accent-soft text-accent text-xs font-medium"
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => onComplete(summary)}
                className="w-full h-12 rounded-2xl bg-accent text-white text-sm font-medium inline-flex items-center justify-center gap-2 shadow-xs hover:opacity-95 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{t("pretest.finish")}</span>
              </button>
            </div>
          ) : current ? (
            <div className="space-y-4">
              {/* Progress + topic + difficulty badge */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-ink truncate">{current.topic}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        current.difficulty === "basic"
                          ? "bg-ok-soft text-ok"
                          : current.difficulty === "intermediate"
                            ? "bg-accent-soft text-accent"
                            : "bg-warn-soft text-warn"
                      }`}
                    >
                      {t(`pretest.diff.${current.difficulty}`)}
                    </span>
                    <span className="text-muted font-medium">
                      {qIdx + 1}/{questions.length}
                    </span>
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-panel-2 overflow-hidden">
                  <div
                    className="h-full bg-accent transition-all"
                    style={{ width: `${((qIdx + 1) / questions.length) * 100}%` }}
                  />
                </div>
              </div>

              {/* Question */}
              <div className="rounded-2xl bg-bg border border-line p-4 text-sm text-ink">
                <Markdown content={current.question} />
              </div>

              {/* Options */}
              <div className="space-y-2">
                {current.options.map((opt, i) => {
                  const selected = answers[current.id] === opt;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => pickAndAdvance(current.id, opt)}
                      className={`w-full text-left px-4 py-3 rounded-2xl border text-xs sm:text-sm transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        selected
                          ? "bg-accent-soft/60 border-accent text-accent"
                          : "bg-panel border-line hover:border-accent/50 hover:bg-bg text-ink"
                      }`}
                    >
                      <div className="flex-1">
                        <Markdown content={opt} />
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 opacity-40 shrink-0" />
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => pickAndAdvance(current.id, UNSURE_SENTINEL)}
                  className="w-full h-11 px-4 rounded-2xl border border-dashed border-line hover:border-muted bg-panel-2/60 text-xs font-medium text-muted hover:text-ink inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>{t("pretest.unsure")}</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer skip link while taking pre-test */}
        {!summary && !error && (
          <div className="px-5 py-3 border-t border-line bg-bg/60 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={onSkipPretest}
              className="text-xs font-medium text-muted hover:text-ink inline-flex items-center gap-1.5 cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>{t("pretest.skip")}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
