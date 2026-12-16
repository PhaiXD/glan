"use client";

import { Cloud, CloudOff, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { useDrive } from "@/lib/drive/provider";
import { useI18n } from "@/lib/i18n/provider";

export function DriveSyncPill({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const { locale } = useI18n();
  const { googleConfigured, user, syncState, signIn, syncNow } = useDrive();

  if (!googleConfigured) {
    return (
      <button
        type="button"
        onClick={onOpenSettings}
        title="Configure Google Drive sync"
        className="h-9 px-3 rounded-full border border-line bg-panel text-muted hover:text-ink text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
      >
        <CloudOff className="w-3.5 h-3.5" />
        <span className="hidden md:inline">{locale === "th" ? "เฉพาะเครื่องนี้" : "Local only"}</span>
      </button>
    );
  }

  if (!user) {
    return (
      <button
        type="button"
        onClick={() => void signIn()}
        className="h-9 px-3 rounded-full border border-accent/30 bg-accent-soft/50 text-accent hover:bg-accent-soft text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
      >
        <Cloud className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{locale === "th" ? "เชื่อม Google Drive" : "Connect Drive"}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void syncNow()}
      title={`${user.email} — ${syncState}`}
      className="h-9 px-3 rounded-full border border-line bg-panel hover:bg-panel-2 text-xs font-medium text-ink inline-flex items-center gap-1.5 cursor-pointer"
    >
      {syncState === "syncing" ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
      ) : syncState === "error" ? (
        <AlertCircle className="w-3.5 h-3.5 text-bad" />
      ) : (
        <CheckCircle2 className="w-3.5 h-3.5 text-ok" />
      )}
      <span className="hidden sm:inline max-w-[140px] truncate">
        {syncState === "syncing"
          ? locale === "th"
            ? "กำลังซิงก์…"
            : "Syncing…"
          : user.name || user.email}
      </span>
    </button>
  );
}
