"use client";

import { useEffect } from "react";
import { AlertTriangle, Trash2, RefreshCw } from "lucide-react";

export function ConfirmModal({
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = "warn",
  onCancel,
  onConfirm,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  tone?: "warn" | "danger" | "accent";
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const iconWrap =
    tone === "danger"
      ? "bg-bad-soft text-bad"
      : tone === "accent"
        ? "bg-accent-soft text-accent"
        : "bg-warn-soft text-warn";

  const confirmBtn =
    tone === "danger"
      ? "bg-bad text-white"
      : tone === "accent"
        ? "bg-accent text-white"
        : "bg-warn text-white";

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm rounded-3xl bg-panel border border-line shadow-xl p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${iconWrap}`}>
            {tone === "danger" ? (
              <Trash2 className="w-5 h-5" />
            ) : tone === "accent" ? (
              <RefreshCw className="w-5 h-5" />
            ) : (
              <AlertTriangle className="w-5 h-5" />
            )}
          </div>
          <h3 className="text-base font-semibold text-ink">{title}</h3>
        </div>
        <p className="text-xs text-muted leading-relaxed">{message}</p>
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="h-10 px-4 rounded-xl text-xs font-medium text-muted hover:bg-panel-2 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`h-10 px-4 rounded-xl text-xs font-medium hover:opacity-95 cursor-pointer ${confirmBtn}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
