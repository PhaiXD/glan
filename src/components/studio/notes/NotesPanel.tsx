"use client";

import { useRef, useState } from "react";
import { Eye, Pencil, Send, Check } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Markdown } from "@/components/ui/Markdown";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";

export function NotesPanel() {
  const { t } = useI18n();
  const { data, setData, triggerChat } = useWorkspace();
  const [content, setContent] = useState(data.noteContent);
  const [prevNbId, setPrevNbId] = useState(data.notebook.id);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (prevNbId !== data.notebook.id) {
    setPrevNbId(data.notebook.id);
    setContent(data.noteContent);
  }

  function onChange(val: string) {
    setContent(val);
    setSaveState("saving");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      const res = await fetch(`/api/notebooks/${data.notebook.id}/notes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: val }),
      });
      if (res.ok) {
        setData((prev) => ({ ...prev, noteContent: val }));
        setSaveState("saved");
      } else {
        setSaveState("idle");
      }
    }, 800);
  }

  function sendToTutor() {
    const trimmed = content.trim();
    if (!trimmed) return;
    triggerChat({
      text: `Here are my scratch notes — can you check my thinking?\n\n${trimmed.slice(0, 4000)}`,
    });
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-3 py-2 border-b border-line flex items-center justify-between gap-2 bg-bg/60 shrink-0">
        <div className="inline-flex rounded-xl bg-panel-2 p-0.5">
          <button
            type="button"
            onClick={() => setMode("write")}
            className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
              mode === "write" ? "bg-panel text-accent shadow-xs" : "text-muted hover:text-ink"
            }`}
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{t("notes.write")}</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("preview")}
            className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
              mode === "preview" ? "bg-panel text-accent shadow-xs" : "text-muted hover:text-ink"
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{t("notes.preview")}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {saveState === "saving" && <span className="text-[11px] text-muted">{t("board.saving")}</span>}
          {saveState === "saved" && (
            <span className="text-[11px] text-ok inline-flex items-center gap-0.5">
              <Check className="w-3 h-3" />
              {t("board.saved")}
            </span>
          )}
          <button
            type="button"
            onClick={sendToTutor}
            disabled={!content.trim()}
            className="h-8 px-3 rounded-xl bg-accent-soft text-accent text-xs font-medium inline-flex items-center gap-1 hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-3 h-3" />
            <span>{t("notes.sendToTutor")}</span>
          </button>
        </div>
      </div>

      {mode === "write" ? (
        <textarea
          value={content}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t("notes.placeholder")}
          className="flex-1 w-full p-4 bg-panel outline-none resize-none text-sm leading-relaxed font-sans"
        />
      ) : (
        <div className="flex-1 overflow-y-auto scroll-thin p-4 text-sm">
          {content.trim() ? (
            <Markdown content={content} />
          ) : (
            <p className="text-xs text-muted">{t("notes.placeholder")}</p>
          )}
        </div>
      )}
    </div>
  );
}
