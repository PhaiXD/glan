"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Group, Panel, Separator, type PanelImperativeHandle } from "react-resizable-panels";
import {
  ArrowLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  BookOpen,
  MessageSquare,
  Sparkles,
  FileQuestion,
  Layers,
  StickyNote,
  PenTool,
  Maximize2,
  Minimize2,
  Settings,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { LangSwitch } from "@/components/ui/LangSwitch";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { SettingsModal } from "@/components/settings/SettingsModal";
import { DriveSyncPill } from "@/components/drive/DriveSyncPill";
import { useWorkspace } from "./WorkspaceContext";
import type { StudioTab } from "@/lib/types";

interface ShellSlots {
  left: React.ReactNode;
  center: React.ReactNode;
  quiz: React.ReactNode;
  flashcards: React.ReactNode;
  notes: React.ReactNode;
  whiteboard: React.ReactNode;
}

export function WorkspaceShell({ left, center, quiz, flashcards, notes, whiteboard }: ShellSlots) {
  const { t } = useI18n();
  const {
    notebook,
    updateNotebookMeta,
    studioTab,
    setStudioTab,
    mobilePane,
    setMobilePane,
    boardFocus,
    setBoardFocus,
  } = useWorkspace();

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(notebook.title);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [floatingChatOpen, setFloatingChatOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(true);
  const [showSettings, setShowSettings] = useState(false);

  const leftRef = useRef<PanelImperativeHandle | null>(null);
  const rightRef = useRef<PanelImperativeHandle | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  async function commitTitle() {
    const clean = titleDraft.trim();
    setEditingTitle(false);
    if (clean && clean !== notebook.title) {
      await updateNotebookMeta({ title: clean });
    } else {
      setTitleDraft(notebook.title);
    }
  }

  function toggleLeft() {
    if (!leftRef.current) return;
    if (leftRef.current.isCollapsed()) {
      leftRef.current.expand();
      setLeftCollapsed(false);
    } else {
      leftRef.current.collapse();
      setLeftCollapsed(true);
    }
  }

  function toggleRight() {
    if (!rightRef.current) return;
    if (rightRef.current.isCollapsed()) {
      rightRef.current.expand();
      setRightCollapsed(false);
    } else {
      rightRef.current.collapse();
      setRightCollapsed(true);
    }
  }

  const studioTabs: { id: StudioTab; label: string; icon: React.ReactNode }[] = [
    { id: "quiz", label: t("studio.quiz"), icon: <FileQuestion className="w-4 h-4" /> },
    { id: "flashcards", label: t("studio.flashcards"), icon: <Layers className="w-4 h-4" /> },
    { id: "notes", label: t("studio.notes"), icon: <StickyNote className="w-4 h-4" /> },
    { id: "whiteboard", label: t("studio.whiteboard"), icon: <PenTool className="w-4 h-4" /> },
  ];

  const studioPanel = (
    <div className="h-full flex flex-col bg-panel rounded-2xl border border-line overflow-hidden">
      <div className="px-3 py-2 border-b border-line flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto scroll-thin" role="tablist">
          {studioTabs.map((tab) => {
            const active = studioTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStudioTab(tab.id)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  active ? "bg-accent-soft text-accent" : "text-muted hover:bg-panel-2 hover:text-ink"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {studioTab === "whiteboard" && (
          <button
            type="button"
            onClick={() => setBoardFocus(!boardFocus)}
            title={boardFocus ? t("studio.exitFocus") : t("studio.focus")}
            className="w-9 h-9 rounded-xl text-muted hover:text-ink hover:bg-panel-2 flex items-center justify-center shrink-0 cursor-pointer"
          >
            {boardFocus ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 relative">
        {studioTab === "quiz" && <div className="h-full overflow-y-auto scroll-thin">{quiz}</div>}
        {studioTab === "flashcards" && <div className="h-full overflow-y-auto scroll-thin">{flashcards}</div>}
        {studioTab === "notes" && <div className="h-full flex flex-col">{notes}</div>}
        {/* Keep whiteboard mounted when selected so canvas state persists */}
        <div className={`h-full ${studioTab === "whiteboard" ? "block" : "hidden"}`}>{whiteboard}</div>
      </div>
    </div>
  );

  // Whiteboard full-screen focus mode (great for Apple Pencil on iPad)
  if (boardFocus) {
    return (
      <div className="h-app w-full bg-bg safe-pad flex flex-col overflow-hidden relative">
        <div className="h-13 px-3 border-b border-line bg-panel flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-lg">{notebook.emoji}</span>
            <span className="text-sm font-semibold truncate">{notebook.title}</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-accent-soft text-accent font-medium">
              {t("studio.whiteboard")}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFloatingChatOpen((v) => !v)}
              className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer ${
                floatingChatOpen
                  ? "bg-accent text-white border-accent"
                  : "bg-panel-2 text-ink border-line hover:bg-accent-soft"
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>{t("panel.chat")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBoardFocus(false);
                setFloatingChatOpen(false);
              }}
              className="h-9 px-3 rounded-xl bg-panel-2 text-ink text-xs font-medium inline-flex items-center gap-1.5 hover:bg-line cursor-pointer"
            >
              <Minimize2 className="w-4 h-4" />
              <span>{t("studio.exitFocus")}</span>
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 relative">
          {whiteboard}

          {floatingChatOpen && (
            <div className="absolute right-3 bottom-3 top-3 w-[min(400px,calc(100%-24px))] rounded-2xl bg-panel border border-line shadow-xl flex flex-col overflow-hidden z-30">
              <div className="px-3 py-2 border-b border-line flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">{t("panel.chat")}</span>
                <button
                  type="button"
                  onClick={() => setFloatingChatOpen(false)}
                  className="text-xs text-muted hover:text-ink px-2 py-1 rounded-lg cursor-pointer"
                >
                  {t("common.close")}
                </button>
              </div>
              <div className="flex-1 min-h-0">{center}</div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-app w-full bg-bg safe-pad flex flex-col overflow-hidden">
      {/* Top bar */}
      <header className="h-14 px-3 lg:px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href="/"
            className="w-10 h-10 rounded-full hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink shrink-0"
            title={t("common.back")}
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>

          <span className="text-xl shrink-0">{notebook.emoji}</span>

          {editingTitle ? (
            <input
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitTitle();
                if (e.key === "Escape") {
                  setTitleDraft(notebook.title);
                  setEditingTitle(false);
                }
              }}
              autoFocus
              className="h-9 px-2.5 rounded-xl bg-panel border border-accent outline-none text-sm font-semibold min-w-[140px] max-w-[300px]"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitleDraft(notebook.title);
                setEditingTitle(true);
              }}
              className="text-sm sm:text-base font-semibold text-ink hover:text-accent truncate text-left cursor-pointer"
            >
              {notebook.title}
            </button>
          )}
        </div>

        {/* Center segmented switcher for iPad portrait / Split View / mobile */}
        {!isDesktop && (
          <div className="inline-flex rounded-full bg-panel-2 p-1 border border-line">
            {(
              [
                { id: "sources", label: t("panel.sources"), icon: <BookOpen className="w-4 h-4" /> },
                { id: "chat", label: t("panel.chat"), icon: <MessageSquare className="w-4 h-4" /> },
                { id: "studio", label: t("panel.studio"), icon: <Sparkles className="w-4 h-4" /> },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setMobilePane(p.id)}
                className={`h-9 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  mobilePane === p.id ? "bg-panel text-accent shadow-xs" : "text-muted hover:text-ink"
                }`}
              >
                {p.icon}
                <span className="hidden sm:inline">{p.label}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0">
          {isDesktop && (
            <>
              <button
                type="button"
                onClick={toggleLeft}
                title={t("panel.sources")}
                className="w-9 h-9 rounded-full hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
              >
                {leftCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={toggleRight}
                title={t("panel.studio")}
                className="w-9 h-9 rounded-full hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
              >
                {rightCollapsed ? <PanelRightOpen className="w-4 h-4" /> : <PanelRightClose className="w-4 h-4" />}
              </button>
            </>
          )}

          <DriveSyncPill onOpenSettings={() => setShowSettings(true)} />
          <ThemeToggle />

          {/* Tutor language toggle (synced to notebook) */}
          <LangSwitch
            value={notebook.language}
            onChange={(l) => updateNotebookMeta({ language: l })}
          />

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            title={t("settings.title")}
            className="w-9 h-9 rounded-full hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main workspace area */}
      <div className="flex-1 min-h-0 px-2.5 pb-2.5">
        {isDesktop ? (
          <Group orientation="horizontal" className="h-full">
            <Panel
              id="sources"
              panelRef={leftRef}
              defaultSize="24%"
              minSize="18%"
              maxSize="40%"
              collapsible
              collapsedSize={0}
              onResize={(size) => setLeftCollapsed(size.asPercentage === 0)}
            >
              <div className="h-full bg-panel rounded-2xl border border-line overflow-hidden flex flex-col">
                {left}
              </div>
            </Panel>

            <Separator />

            <Panel id="chat" defaultSize="40%" minSize="26%">
              <div className="h-full bg-panel rounded-2xl border border-line overflow-hidden flex flex-col">
                {center}
              </div>
            </Panel>

            <Separator />

            <Panel
              id="studio"
              panelRef={rightRef}
              defaultSize="36%"
              minSize="22%"
              maxSize="55%"
              collapsible
              collapsedSize={0}
              onResize={(size) => setRightCollapsed(size.asPercentage === 0)}
            >
              {studioPanel}
            </Panel>
          </Group>
        ) : (
          <div className="h-full">
            <div className={`h-full bg-panel rounded-2xl border border-line overflow-hidden flex-col ${mobilePane === "sources" ? "flex" : "hidden"}`}>
              {left}
            </div>
            <div className={`h-full bg-panel rounded-2xl border border-line overflow-hidden flex-col ${mobilePane === "chat" ? "flex" : "hidden"}`}>
              {center}
            </div>
            <div className={`h-full ${mobilePane === "studio" ? "block" : "hidden"}`}>
              {studioPanel}
            </div>
          </div>
        )}
      </div>

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
}
