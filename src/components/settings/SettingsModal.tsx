"use client";

import { useEffect, useRef, useState } from "react";
import {
  X,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Trash2,
  Cloud,
  RefreshCw,
  LogOut,
  Download,
  Upload,
  Plus,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { useDrive } from "@/lib/drive/provider";
import {
  exportBackupPayload,
  getLocalSettings,
  replaceWithMergedBackup,
  saveLocalSettings,
} from "@/lib/local/db";
import { mergeBackups } from "@/lib/local/merge";
import { getNormalizedApiKeys, type GlanBackupPayload } from "@/lib/local/types";

function maskKey(k: string): string {
  const clean = k.trim();
  if (!clean) return "";
  if (clean.length <= 8) return "••••••••";
  return `${clean.slice(0, 4)}••••••${clean.slice(-4)}`;
}

export function SettingsModal({
  onClose,
  onUpdated,
}: {
  onClose: () => void;
  onUpdated?: (hasKey: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const { googleConfigured, user, syncState, syncError, signIn, signOut, syncNow } = useDrive();

  const [loading, setLoading] = useState(true);
  const [savedKeys, setSavedKeys] = useState<string[]>([]);
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [showModels, setShowModels] = useState(false);
  const [modelFast, setModelFast] = useState("");
  const [modelDeep, setModelDeep] = useState("");
  const [modelSyllabus, setModelSyllabus] = useState("");
  const importRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    getLocalSettings().then((s) => {
      if (!active) return;
      setSavedKeys(getNormalizedApiKeys(s));
      setModelFast(s.models.fast);
      setModelDeep(s.models.deep);
      setModelSyllabus(s.models.syllabus);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleTestAndAdd() {
    // Allow adding one key or pasting multiple keys separated by newlines/commas
    const candidates = apiKeyDraft
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (candidates.length === 0 || busy) return;

    setBusy(true);
    setMessage(null);
    try {
      const validNew: string[] = [];
      for (const candidate of candidates) {
        if (savedKeys.includes(candidate)) continue;
        const res = await fetch("/api/ai/test-key", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ apiKey: candidate }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.ok) {
          setMessage({
            kind: "err",
            text: `${maskKey(candidate)}: ${body.error || "Invalid Gemini API key."}`,
          });
          setBusy(false);
          return;
        }
        validNew.push(candidate);
      }

      if (validNew.length === 0) {
        setMessage({
          kind: "ok",
          text: locale === "th" ? "คีย์นี้ถูกบันทึกไว้แล้ว" : "This API key is already saved.",
        });
        setApiKeyDraft("");
        setBusy(false);
        return;
      }

      const nextKeys = [...savedKeys, ...validNew];
      await saveLocalSettings({ apiKeys: nextKeys });
      setSavedKeys(nextKeys);
      setApiKeyDraft("");
      onUpdated?.(nextKeys.length > 0);
      setMessage({
        kind: "ok",
        text:
          nextKeys.length > 1
            ? locale === "th"
              ? `บันทึกแล้ว! มี ${nextKeys.length} คีย์ (สลับอัตโนมัติเมื่อถึงลิมิต)`
              : `Saved! ${nextKeys.length} keys active (auto-rotates on rate limit).`
            : t("settings.savedOk"),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestSingle(key: string) {
    if (testingKey) return;
    setTestingKey(key);
    setMessage(null);
    try {
      const res = await fetch("/api/ai/test-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: key }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok) {
        setMessage({ kind: "ok", text: `${maskKey(key)} ✓ OK` });
      } else {
        setMessage({ kind: "err", text: `${maskKey(key)}: ${body.error || "Failed"}` });
      }
    } finally {
      setTestingKey(null);
    }
  }

  async function handleRemoveKey(keyToRemove: string) {
    if (busy) return;
    setBusy(true);
    try {
      const nextKeys = savedKeys.filter((k) => k !== keyToRemove);
      await saveLocalSettings({ apiKeys: nextKeys });
      setSavedKeys(nextKeys);
      onUpdated?.(nextKeys.length > 0);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveModels() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await saveLocalSettings({
        models: {
          fast: modelFast.trim(),
          deep: modelDeep.trim(),
          syllabus: modelSyllabus.trim(),
        },
      });
      setMessage({ kind: "ok", text: t("common.save") + " ✓" });
    } finally {
      setBusy(false);
    }
  }

  async function handleExportJson() {
    const data = await exportBackupPayload();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `glan-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportJson(file: File | null) {
    if (!file) return;
    try {
      const text = await file.text();
      const incoming = JSON.parse(text) as GlanBackupPayload;
      if (!incoming || incoming.version !== 1 || !Array.isArray(incoming.notebooks)) {
        setMessage({ kind: "err", text: "Invalid GLAN backup file." });
        return;
      }
      const current = await exportBackupPayload();
      const merged = mergeBackups(current, incoming);
      await replaceWithMergedBackup(merged);
      const nextKeys = getNormalizedApiKeys(merged.settings);
      setSavedKeys(nextKeys);
      onUpdated?.(nextKeys.length > 0);
      setMessage({ kind: "ok", text: locale === "th" ? "นำเข้าข้อมูลสำเร็จ!" : "Backup imported!" });
    } catch {
      setMessage({ kind: "err", text: "Could not read backup file." });
    }
  }

  const hasKey = savedKeys.length > 0;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg max-h-[90dvh] rounded-3xl bg-panel border border-line shadow-xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-accent" />
            <h2 className="text-base font-semibold text-ink">{t("settings.title")}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto scroll-thin p-5 space-y-5">
          {loading ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-accent" />
            </div>
          ) : (
            <>
              {/* Google Drive Sync Card */}
              <div className="rounded-2xl border border-line bg-bg p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Cloud className="w-4 h-4 text-accent" />
                    <span className="text-xs font-semibold text-ink">
                      {locale === "th"
                        ? "ซิงก์ Google Drive (โฟลเดอร์แอปแบบซ่อน)"
                        : "Google Drive Sync (Hidden App Data)"}
                    </span>
                  </div>
                </div>

                {!googleConfigured ? (
                  <p className="text-[11px] text-muted leading-relaxed">
                    {locale === "th"
                      ? "ข้อมูลทั้งหมดถูกเก็บไว้ในเครื่องนี้ทันที (เร็ว 0ms) เพิ่ม NEXT_PUBLIC_GOOGLE_CLIENT_ID ใน Vercel เพื่อเปิดซิงก์ข้ามอุปกรณ์ผ่าน Google Drive ของแต่ละคน"
                      : "All notebooks and your API keys are saved instantly on this device (0ms). Add NEXT_PUBLIC_GOOGLE_CLIENT_ID in Vercel to enable private per-user Google Drive sync."}
                  </p>
                ) : user ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-ink truncate">{user.name || user.email}</p>
                        <p className="text-[11px] text-muted truncate">{user.email}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void syncNow()}
                          disabled={syncState === "syncing"}
                          className="h-8 px-3 rounded-xl bg-accent-soft text-accent text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${syncState === "syncing" ? "animate-spin" : ""}`} />
                          <span>{locale === "th" ? "ซิงก์เลย" : "Sync now"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={signOut}
                          className="h-8 px-2.5 rounded-xl bg-panel border border-line text-muted hover:text-bad text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-muted">
                      {locale === "th"
                        ? "สมุด โน้ต ไวท์บอร์ด แฟลชการ์ด และ Gemini API keys จะถูกซิงก์อัตโนมัติในพื้นที่ส่วนตัวของ Google Drive คุณ"
                        : "Your notebooks, whiteboards, flashcards, and Gemini API keys sync automatically to your private Google Drive appDataFolder."}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-[11px] text-muted leading-relaxed">
                      {locale === "th"
                        ? "เชื่อมต่อบัญชี Google ของคุณเพื่อเก็บสมุดและ Gemini API keys ไว้ในโฟลเดอร์แอปแบบซ่อนใน Google Drive ส่วนตัว — ใช้ข้าม iPad และคอมพิวเตอร์ได้ทันที"
                        : "Sign in with Google to sync your notebooks and Gemini API keys to your own private hidden Google Drive folder — seamless across iPad and desktop."}
                    </p>
                    <button
                      type="button"
                      onClick={() => void signIn()}
                      className="w-full h-10 rounded-xl bg-panel border border-line hover:border-accent/50 text-ink text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Cloud className="w-4 h-4 text-accent" />
                      <span>{locale === "th" ? "เชื่อมต่อ Google Drive" : "Sign in with Google Drive"}</span>
                    </button>
                  </div>
                )}

                {syncError && <p className="text-xs text-bad">{syncError}</p>}
              </div>

              {/* Multi-Key Pool Status & List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <label className="text-xs font-semibold text-ink">{t("settings.apiKey")}</label>
                    {savedKeys.length > 1 && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-ok-soft text-ok">
                        {locale === "th"
                          ? `${savedKeys.length} คีย์ · สลับอัตโนมัติ`
                          : `${savedKeys.length} keys · Auto-failover`}
                      </span>
                    )}
                  </div>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-accent hover:underline inline-flex items-center gap-1"
                  >
                    <span>Google AI Studio</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                {!hasKey ? (
                  <div className="rounded-2xl border border-warn/25 bg-warn-soft/60 px-4 py-3 flex items-center gap-2.5">
                    <AlertCircle className="w-4 h-4 text-warn shrink-0" />
                    <p className="text-xs font-semibold text-warn">{t("settings.status.none")}</p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {savedKeys.map((key, idx) => (
                      <div
                        key={key}
                        className="rounded-2xl border border-ok/25 bg-ok-soft/45 px-3.5 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CheckCircle2 className="w-4 h-4 text-ok shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-ink">
                              {locale === "th" ? `คีย์ #${idx + 1}` : `Key #${idx + 1}`}
                              {idx === 0 && (
                                <span className="ml-1.5 text-[10px] font-medium text-ok">
                                  {locale === "th" ? "(หลัก)" : "(Primary)"}
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-muted font-mono truncate">{maskKey(key)}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleTestSingle(key)}
                            disabled={testingKey === key}
                            className="h-7 px-2.5 rounded-lg bg-panel border border-line text-[11px] font-medium text-muted hover:text-ink cursor-pointer"
                          >
                            {testingKey === key ? "…" : locale === "th" ? "ทดสอบ" : "Test"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemoveKey(key)}
                            disabled={busy}
                            title={t("settings.removeKey")}
                            className="w-7 h-7 rounded-lg text-muted hover:text-bad hover:bg-bad-soft flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Add another API key */}
                <input
                  type="password"
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleTestAndAdd();
                  }}
                  placeholder={
                    hasKey
                      ? locale === "th"
                        ? "เพิ่ม Gemini API key สำรองอีกตัว…"
                        : "Add another backup Gemini API key…"
                      : t("settings.apiKeyPlaceholder")
                  }
                  autoComplete="off"
                  className="w-full h-11 px-3.5 rounded-xl bg-panel-2 border border-transparent focus:border-accent focus:bg-panel outline-none text-sm font-mono"
                />

                <p className="text-[11px] text-muted leading-relaxed">
                  {locale === "th"
                    ? "เพิ่มได้หลายคีย์ — หากคีย์หนึ่งติดลิมิต (429) ระบบจะสลับไปใช้คีย์ถัดไปโดยอัตโนมัติ"
                    : "You can add multiple keys — if one hits a rate/quota limit (429), GLAN automatically switches to the next key."}
                </p>

                <button
                  type="button"
                  onClick={() => void handleTestAndAdd()}
                  disabled={busy || !apiKeyDraft.trim()}
                  className="w-full h-11 rounded-xl bg-accent text-white text-sm font-medium inline-flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-45 cursor-pointer"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>
                    {hasKey
                      ? locale === "th"
                        ? "ทดสอบและเพิ่มคีย์"
                        : "Test & Add Key"
                      : t("settings.testAndSave")}
                  </span>
                </button>
              </div>

              {message && (
                <p
                  className={`text-xs px-3.5 py-2.5 rounded-xl ${
                    message.kind === "ok" ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad"
                  }`}
                >
                  {message.text}
                </p>
              )}

              {/* Export / Import Backup */}
              <div className="border-t border-line pt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportJson()}
                  className="flex-1 h-9 rounded-xl border border-line bg-bg hover:bg-panel-2 text-xs font-medium text-ink inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{locale === "th" ? "สำรองไฟล์ JSON" : "Export JSON"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => importRef.current?.click()}
                  className="flex-1 h-9 rounded-xl border border-line bg-bg hover:bg-panel-2 text-xs font-medium text-ink inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{locale === "th" ? "นำเข้า JSON" : "Import JSON"}</span>
                </button>
                <input
                  ref={importRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    void handleImportJson(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
              </div>

              {/* Advanced Model Routing */}
              <div className="border-t border-line pt-4">
                <button
                  type="button"
                  onClick={() => setShowModels((v) => !v)}
                  className="flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink cursor-pointer"
                >
                  {showModels ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  <span>{t("settings.models")}</span>
                </button>

                {showModels && (
                  <div className="mt-3 space-y-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted">{t("settings.modelFast")}</label>
                      <input
                        value={modelFast}
                        onChange={(e) => setModelFast(e.target.value)}
                        className="w-full h-9 px-3 rounded-xl bg-panel-2 border border-line text-xs font-mono outline-none focus:border-accent"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted">{t("settings.modelDeep")}</label>
                      <input
                        value={modelDeep}
                        onChange={(e) => setModelDeep(e.target.value)}
                        className="w-full h-9 px-3 rounded-xl bg-panel-2 border border-line text-xs font-mono outline-none focus:border-accent"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted">{t("settings.modelSyllabus")}</label>
                      <input
                        value={modelSyllabus}
                        onChange={(e) => setModelSyllabus(e.target.value)}
                        className="w-full h-9 px-3 rounded-xl bg-panel-2 border border-line text-xs font-mono outline-none focus:border-accent"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSaveModels()}
                      disabled={busy}
                      className="h-9 px-4 rounded-xl bg-panel-2 hover:bg-accent-soft text-xs font-medium text-ink cursor-pointer"
                    >
                      {t("settings.saveModels")}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
