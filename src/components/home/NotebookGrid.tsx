"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus, BookOpen, Trash2, Pencil, Lock, Check, X, FileText, CheckCircle2, Settings, KeyRound } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { LangSwitch } from "@/components/ui/LangSwitch";
import { SettingsModal } from "@/components/settings/SettingsModal";
import type { NotebookSummary } from "@/lib/types";

const EMOJIS = ["📘", "🧮", "🧪", "⚡", "💻", "🧬", "📐", "🌍", "🧠", "🎨"];

export function NotebookGrid({
  initial,
  passcodeEnabled = false,
  initialHasKey = true,
}: {
  initial: NotebookSummary[];
  passcodeEnabled?: boolean;
  initialHasKey?: boolean;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [notebooks, setNotebooks] = useState<NotebookSummary[]>(initial);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [hasKey, setHasKey] = useState(initialHasKey);

  async function createNotebook() {
    if (creating) return;
    setCreating(true);
    try {
      const emoji = EMOJIS[notebooks.length % EMOJIS.length];
      const res = await fetch("/api/notebooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: t("home.untitled"), emoji, language: locale }),
      });
      if (!res.ok) return;
      const { notebook } = await res.json();
      router.push(`/n/${notebook.id}`);
    } finally {
      setCreating(false);
    }
  }

  async function saveRename(id: string) {
    const trimmed = editTitle.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    const res = await fetch(`/api/notebooks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: trimmed }),
    });
    if (res.ok) {
      setNotebooks((prev) => prev.map((n) => (n.id === id ? { ...n, title: trimmed } : n)));
    }
    setEditingId(null);
  }

  async function removeNotebook(id: string) {
    if (!window.confirm(t("home.deleteConfirm"))) return;
    const res = await fetch(`/api/notebooks/${id}`, { method: "DELETE" });
    if (res.ok) {
      setNotebooks((prev) => prev.filter((n) => n.id !== id));
    }
  }

  async function logout() {
    await fetch("/api/login", { method: "DELETE" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="min-h-dvh bg-bg safe-pad flex flex-col">
      <header className="sticky top-0 z-10 bg-bg/90 backdrop-blur-sm border-b border-line">
        <div className="max-w-5xl mx-auto px-5 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-accent text-white flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <span className="font-semibold text-base tracking-tight text-ink">{t("app.name")}</span>
              <span className="hidden sm:inline text-xs text-muted ml-2">{t("app.tagline")}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <LangSwitch />
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              title={t("settings.title")}
              className="relative h-9 px-3 rounded-full border border-line bg-panel text-muted hover:text-ink text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t("settings.apiKey")}</span>
              {!hasKey && <span className="w-2 h-2 rounded-full bg-warn absolute -top-0.5 -right-0.5" />}
            </button>
            {passcodeEnabled && (
              <button
                type="button"
                onClick={logout}
                title={t("home.logout")}
                className="h-9 px-3 rounded-full border border-line bg-panel text-muted hover:text-ink text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t("home.logout")}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-5 py-8">
        {!hasKey && (
          <div className="mb-6 rounded-2xl border border-warn/30 bg-warn-soft/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-warn font-medium">
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>{t("settings.needsKeyBanner")}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="h-9 px-3.5 rounded-xl bg-warn text-white text-xs font-medium hover:opacity-95 cursor-pointer"
            >
              {t("settings.apiKey")}
            </button>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 mb-6">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{t("home.title")}</h1>
          <button
            type="button"
            onClick={createNotebook}
            disabled={creating}
            className="h-11 px-5 rounded-full bg-accent text-white font-medium text-sm inline-flex items-center gap-2 shadow-xs hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{creating ? t("common.loading") : t("home.new")}</span>
          </button>
        </div>

        {notebooks.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-line bg-panel p-12 text-center">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-accent-soft text-accent flex items-center justify-center">
              <BookOpen className="w-7 h-7" />
            </div>
            <p className="text-muted text-sm max-w-md mx-auto mb-6">{t("home.empty")}</p>
            <button
              type="button"
              onClick={createNotebook}
              disabled={creating}
              className="h-11 px-5 rounded-full bg-accent text-white font-medium text-sm inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t("home.new")}</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {notebooks.map((nb) => {
              const pct = nb.totalCheckpoints > 0 ? Math.round((nb.masteredCount / nb.totalCheckpoints) * 100) : 0;
              const isEditing = editingId === nb.id;
              return (
                <div
                  key={nb.id}
                  className="group rounded-3xl bg-panel border border-line hover:border-accent/40 hover:shadow-sm transition-all p-5 flex flex-col justify-between min-h-[172px]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <span className="text-3xl leading-none">{nb.emoji}</span>
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] uppercase font-medium px-2 py-0.5 rounded-full bg-panel-2 text-muted">
                          {nb.language === "th" ? "ไทย" : "EN"}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(nb.id);
                            setEditTitle(nb.title);
                          }}
                          title={t("home.rename")}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-panel-2 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeNotebook(nb.id)}
                          title={t("home.delete")}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-muted hover:text-bad hover:bg-bad-soft cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="flex items-center gap-1.5 mb-2">
                        <input
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") saveRename(nb.id);
                            if (e.key === "Escape") setEditingId(null);
                          }}
                          autoFocus
                          className="flex-1 h-9 px-2.5 rounded-xl bg-panel-2 border border-accent outline-none text-sm font-medium"
                        />
                        <button
                          type="button"
                          onClick={() => saveRename(nb.id)}
                          className="w-9 h-9 rounded-xl bg-accent text-white flex items-center justify-center cursor-pointer"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="w-9 h-9 rounded-xl bg-panel-2 text-muted flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <Link href={`/n/${nb.id}`} className="block">
                        <h2 className="text-base font-semibold text-ink group-hover:text-accent transition-colors line-clamp-2 mb-1">
                          {nb.title}
                        </h2>
                      </Link>
                    )}
                  </div>

                  <Link href={`/n/${nb.id}`} className="block mt-4 space-y-2">
                    <div className="flex items-center gap-3 text-xs text-muted">
                      <span className="inline-flex items-center gap-1">
                        <FileText className="w-3.5 h-3.5" />
                        {t("home.sources", { n: nb.sourceCount })}
                      </span>
                      {nb.totalCheckpoints > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-ok" />
                          {t("home.progress", { done: nb.masteredCount, total: nb.totalCheckpoints })}
                        </span>
                      )}
                    </div>
                    {nb.totalCheckpoints > 0 && (
                      <div className="h-1.5 rounded-full bg-panel-2 overflow-hidden">
                        <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          onUpdated={(ok) => setHasKey(ok)}
        />
      )}
    </div>
  );
}
