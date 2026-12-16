"use client";

import { useEffect, useRef, useState } from "react";
import { Upload, FileText, X, Loader2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { aiHeaders } from "@/lib/local/aiFetch";
import { clientId } from "@/lib/local/db";
import type { LocalSource } from "@/lib/local/types";

const MAX_MB = 4;

export function AddSourceModal({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: (source: LocalSource) => Promise<void>;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"upload" | "paste">("upload");
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0 || busy) return;
    const file = files[0];
    if (file.size > MAX_MB * 1024 * 1024) {
      setError(t("sources.tooLarge", { mb: MAX_MB }));
      return;
    }

    setBusy(true);
    setError("");
    setStatusMsg(t("sources.status.processing"));

    try {
      const form = new FormData();
      form.append("file", file);
      const headers = await aiHeaders();
      const res = await fetch("/api/ai/ingest", {
        method: "POST",
        headers,
        body: form,
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 413) {
          setError("File is larger than 4 MB. Try compressing the PDF or pasting text.");
        } else {
          setError(body.error || t("common.error"));
        }
        setBusy(false);
        return;
      }

      const src: LocalSource = {
        id: clientId(),
        name: body.name || file.name,
        mime: body.mime || file.type || "application/octet-stream",
        size: Number(body.size || file.size),
        status: "ready",
        error: null,
        markdown: body.markdown || "",
        sections: (body.sections || []).map((s: { title: string; content: string }, idx: number) => ({
          id: clientId(),
          idx,
          title: s.title,
          content: s.content,
        })),
        createdAt: Date.now(),
      };

      await onAdded(src);
      onClose();
    } catch (e) {
      setError((e as Error)?.message || t("common.error"));
      setBusy(false);
    }
  }

  async function handlePasteSubmit() {
    if (!pasteText.trim() || busy) return;
    setBusy(true);
    setError("");
    setStatusMsg(t("sources.status.processing"));

    try {
      const headers = await aiHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/ai/ingest", {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: pasteTitle.trim() || "Pasted notes",
          text: pasteText.trim(),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || t("common.error"));
        setBusy(false);
        return;
      }

      const src: LocalSource = {
        id: clientId(),
        name: body.name || pasteTitle.trim() || "Pasted notes",
        mime: "text/markdown",
        size: Number(body.size || pasteText.length),
        status: "ready",
        error: null,
        markdown: body.markdown || "",
        sections: (body.sections || []).map((s: { title: string; content: string }, idx: number) => ({
          id: clientId(),
          idx,
          title: s.title,
          content: s.content,
        })),
        createdAt: Date.now(),
      };

      await onAdded(src);
      onClose();
    } catch (e) {
      setError((e as Error)?.message || t("common.error"));
      setBusy(false);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg rounded-3xl bg-panel border border-line shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">{t("sources.add")}</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="w-9 h-9 rounded-full hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-panel-2">
            <button
              type="button"
              onClick={() => setTab("upload")}
              disabled={busy}
              className={`h-10 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                tab === "upload" ? "bg-panel text-accent shadow-xs" : "text-muted hover:text-ink"
              }`}
            >
              <Upload className="w-4 h-4" />
              <span>{t("sources.upload")}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("paste")}
              disabled={busy}
              className={`h-10 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                tab === "paste" ? "bg-panel text-accent shadow-xs" : "text-muted hover:text-ink"
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>{t("sources.paste")}</span>
            </button>
          </div>

          {tab === "upload" ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleFiles(e.dataTransfer.files);
              }}
              onClick={() => !busy && fileRef.current?.click()}
              className="rounded-2xl border-2 border-dashed border-line hover:border-accent/60 bg-bg p-8 text-center cursor-pointer transition-colors"
            >
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.txt,.md,image/*"
                className="hidden"
                onChange={(e) => void handleFiles(e.target.files)}
              />
              {busy ? (
                <div className="flex flex-col items-center gap-3 py-2">
                  <Loader2 className="w-8 h-8 text-accent animate-spin" />
                  <p className="text-sm font-medium text-ink">{statusMsg}</p>
                </div>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-2xl bg-accent-soft text-accent mx-auto mb-3 flex items-center justify-center">
                    <Upload className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-medium text-ink mb-1">{t("sources.upload")}</p>
                  <p className="text-xs text-muted">{t("sources.uploadHint")} (≤ 4 MB)</p>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <input
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder={t("sources.pasteTitle")}
                disabled={busy}
                className="w-full h-11 px-3.5 rounded-xl bg-panel-2 border border-transparent focus:border-accent focus:bg-panel outline-none text-sm"
              />
              <textarea
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={t("sources.pastePlaceholder")}
                rows={8}
                disabled={busy}
                className="w-full p-3.5 rounded-xl bg-panel-2 border border-transparent focus:border-accent focus:bg-panel outline-none text-sm resize-y"
              />
              <button
                type="button"
                onClick={() => void handlePasteSubmit()}
                disabled={busy || !pasteText.trim()}
                className="w-full h-11 rounded-xl bg-accent text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{busy ? statusMsg : t("common.add")}</span>
              </button>
            </div>
          )}

          {error && <p className="text-xs text-bad bg-bad-soft px-3 py-2 rounded-xl">{error}</p>}
        </div>
      </div>
    </div>
  );
}
