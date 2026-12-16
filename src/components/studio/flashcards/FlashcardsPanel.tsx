"use client";

import { useCallback, useEffect, useState } from "react";
import { Sparkles, Plus, Trash2, Loader2, RotateCcw, CheckCircle2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Markdown } from "@/components/ui/Markdown";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";

interface Flashcard {
  id: string;
  notebookId: string;
  checkpointId: string | null;
  front: string;
  back: string;
  origin: string;
  due: number;
}

export function FlashcardsPanel() {
  const { t } = useI18n();
  const { data } = useWorkspace();

  const [cards, setCards] = useState<Flashcard[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [view, setView] = useState<"study" | "all">("study");
  const [flipped, setFlipped] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [frontDraft, setFrontDraft] = useState("");
  const [backDraft, setBackDraft] = useState("");
  const [error, setError] = useState("");

  const [nowTs, setNowTs] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/notebooks/${data.notebook.id}/flashcards`, { cache: "no-store" });
      if (res.ok) {
        const body = await res.json();
        setCards(body.cards || []);
        setNowTs(body.now ?? Number.MAX_SAFE_INTEGER);
      }
    } finally {
      setLoading(false);
    }
  }, [data.notebook.id]);

  useEffect(() => {
    let active = true;
    fetch(`/api/notebooks/${data.notebook.id}/flashcards`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!active) return;
        if (body) {
          setCards(body.cards || []);
          setNowTs(body.now ?? Number.MAX_SAFE_INTEGER);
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

  const dueCards = cards.filter((c) => c.due <= nowTs);
  const currentCard = dueCards[0] ?? null;

  async function generateCards() {
    if (generating) return;
    setGenerating(true);
    setError("");
    try {
      const res = await fetch(`/api/notebooks/${data.notebook.id}/flashcards`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate", count: 6 }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || t("common.error"));
      } else {
        await load();
        setView("study");
      }
    } finally {
      setGenerating(false);
    }
  }

  async function addCard() {
    if (!frontDraft.trim() || !backDraft.trim()) return;
    const res = await fetch(`/api/notebooks/${data.notebook.id}/flashcards`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ front: frontDraft.trim(), back: backDraft.trim() }),
    });
    if (res.ok) {
      setFrontDraft("");
      setBackDraft("");
      setShowAdd(false);
      await load();
    }
  }

  async function rate(rating: "again" | "hard" | "good" | "easy") {
    if (!currentCard) return;
    setFlipped(false);
    const res = await fetch(`/api/notebooks/${data.notebook.id}/flashcards/${currentCard.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rating }),
    });
    if (res.ok) {
      const body = await res.json();
      if (body.now) setNowTs(body.now);
      setCards((prev) =>
        prev.map((c) => (c.id === currentCard.id ? { ...c, due: body.due } : c)).sort((a, b) => a.due - b.due),
      );
    }
  }

  async function removeCard(id: string) {
    const res = await fetch(`/api/notebooks/${data.notebook.id}/flashcards/${id}`, { method: "DELETE" });
    if (res.ok) setCards((prev) => prev.filter((c) => c.id !== id));
  }

  return (
    <div className="p-4 space-y-4">
      {/* Header actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-panel-2 p-0.5">
          <button
            type="button"
            onClick={() => setView("study")}
            className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${
              view === "study" ? "bg-panel text-accent shadow-xs" : "text-muted hover:text-ink"
            }`}
          >
            {t("cards.study")} ({dueCards.length})
          </button>
          <button
            type="button"
            onClick={() => setView("all")}
            className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${
              view === "all" ? "bg-panel text-accent shadow-xs" : "text-muted hover:text-ink"
            }`}
          >
            {t("cards.all")} ({cards.length})
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="h-9 px-3 rounded-xl border border-line bg-panel text-xs font-medium text-ink inline-flex items-center gap-1 hover:bg-panel-2 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t("cards.add")}</span>
          </button>
          <button
            type="button"
            onClick={generateCards}
            disabled={generating}
            className="h-9 px-3 rounded-xl bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{generating ? t("cards.generating") : t("cards.generate")}</span>
          </button>
        </div>
      </div>

      {error && <p className="text-xs text-bad bg-bad-soft px-3 py-2 rounded-xl">{error}</p>}

      {showAdd && (
        <div className="rounded-2xl border border-line bg-bg p-3.5 space-y-2.5">
          <textarea
            value={frontDraft}
            onChange={(e) => setFrontDraft(e.target.value)}
            placeholder={t("cards.front")}
            rows={2}
            className="w-full p-2.5 rounded-xl bg-panel border border-line outline-none focus:border-accent text-xs resize-none"
          />
          <textarea
            value={backDraft}
            onChange={(e) => setBackDraft(e.target.value)}
            placeholder={t("cards.back")}
            rows={2}
            className="w-full p-2.5 rounded-xl bg-panel border border-line outline-none focus:border-accent text-xs resize-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="h-8 px-3 rounded-lg text-xs text-muted hover:bg-panel-2 cursor-pointer"
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              onClick={addCard}
              disabled={!frontDraft.trim() || !backDraft.trim()}
              className="h-8 px-3 rounded-lg bg-accent text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
            >
              {t("common.save")}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-5 h-5 text-accent animate-spin" />
        </div>
      ) : cards.length === 0 ? (
        <div className="py-10 text-center space-y-3">
          <p className="text-xs text-muted max-w-xs mx-auto leading-relaxed">{t("cards.empty")}</p>
        </div>
      ) : view === "study" ? (
        currentCard ? (
          <div className="space-y-4">
            <p className="text-xs text-muted text-center">{t("cards.due", { n: dueCards.length })}</p>

            <div className="flip cursor-pointer" onClick={() => setFlipped((f) => !f)}>
              <div className={`flip-inner min-h-[220px] ${flipped ? "flipped" : ""}`}>
                <div className="flip-face rounded-3xl border border-line bg-bg p-6 min-h-[220px] flex flex-col items-center justify-center text-center shadow-xs">
                  <span className="text-[11px] uppercase tracking-wider text-muted mb-3">Question</span>
                  <div className="text-sm sm:text-base font-medium text-ink">
                    <Markdown content={currentCard.front} />
                  </div>
                </div>
                <div className="flip-face flip-back rounded-3xl border border-accent/40 bg-accent-soft/25 p-6 min-h-[220px] flex flex-col items-center justify-center text-center shadow-xs">
                  <span className="text-[11px] uppercase tracking-wider text-accent mb-3">Answer</span>
                  <div className="text-sm text-ink">
                    <Markdown content={currentCard.back} />
                  </div>
                </div>
              </div>
            </div>

            {!flipped ? (
              <button
                type="button"
                onClick={() => setFlipped(true)}
                className="w-full h-11 rounded-2xl bg-panel-2 hover:bg-accent-soft text-sm font-medium text-ink inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{t("cards.show")}</span>
              </button>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: "again", label: t("cards.again"), cls: "bg-bad-soft text-bad" },
                    { id: "hard", label: t("cards.hard"), cls: "bg-warn-soft text-warn" },
                    { id: "good", label: t("cards.good"), cls: "bg-accent-soft text-accent" },
                    { id: "easy", label: t("cards.easy"), cls: "bg-ok-soft text-ok" },
                  ] as const
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => rate(b.id)}
                    className={`h-11 rounded-2xl text-xs font-semibold hover:opacity-90 cursor-pointer ${b.cls}`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="py-12 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-ok mx-auto" />
            <p className="text-sm font-medium text-ink">{t("cards.none")}</p>
          </div>
        )
      ) : (
        <div className="space-y-2">
          {cards.map((c) => (
            <div key={c.id} className="rounded-2xl border border-line bg-bg p-3.5 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-semibold text-ink flex-1">
                  <Markdown content={c.front} />
                </div>
                <button
                  type="button"
                  onClick={() => removeCard(c.id)}
                  className="w-7 h-7 rounded-lg hover:bg-bad-soft text-muted hover:text-bad flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-xs text-muted border-t border-line pt-1.5">
                <Markdown content={c.back} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
