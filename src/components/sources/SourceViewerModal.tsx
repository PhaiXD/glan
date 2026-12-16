"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { Markdown } from "@/components/ui/Markdown";
import type { LocalSource } from "@/lib/local/types";

export function SourceViewerModal({ source, onClose }: { source: LocalSource; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[85dvh] rounded-3xl bg-panel border border-line shadow-xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink truncate">{source.name}</h2>
            <p className="text-xs text-muted">{source.mime}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto scroll-thin p-5 text-sm">
          {source.markdown ? (
            <Markdown content={source.markdown} />
          ) : (
            <p className="text-muted text-sm">{source.error || "No extracted content yet."}</p>
          )}
        </div>
      </div>
    </div>
  );
}
