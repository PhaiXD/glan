"use client";

import { useEffect, useState } from "react";
import { X, KeyRound, CheckCircle2, AlertCircle, Loader2, ExternalLink, ChevronDown, ChevronRight, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";

interface SettingsState {
  hasKey: boolean;
  keySource: "device" | "cloud" | "env" | "none";
  maskedKey: string;
  models: {
    fast: string;
    deep: string;
    syllabus: string;
  };
}

export function SettingsModal({
  onClose,
  onUpdated,
}: {
  onClose: () => void;
  onUpdated?: (hasKey: boolean) => void;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState<SettingsState | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [scope, setScope] = useState<"cloud" | "device">("cloud");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [showModels, setShowModels] = useState(false);
  const [modelFast, setModelFast] = useState("");
  const [modelDeep, setModelDeep] = useState("");
  const [modelSyllabus, setModelSyllabus] = useState("");

  async function reloadSettings() {
    const res = await fetch("/api/settings", { cache: "no-store" });
    if (res.ok) {
      const data: SettingsState = await res.json();
      setInfo(data);
      setModelFast(data.models.fast);
      setModelDeep(data.models.deep);
      setModelSyllabus(data.models.syllabus);
      onUpdated?.(data.hasKey);
    }
    setLoading(false);
  }

  useEffect(() => {
    let active = true;
    fetch("/api/settings", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SettingsState | null) => {
        if (!active) return;
        if (data) {
          setInfo(data);
          setModelFast(data.models.fast);
          setModelDeep(data.models.deep);
          setModelSyllabus(data.models.syllabus);
          onUpdated?.(data.hasKey);
        }
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleTestAndSave() {
    const clean = apiKey.trim();
    if (!clean || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const testRes = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: clean }),
      });
      const testBody = await testRes.json().catch(() => ({}));
      if (!testRes.ok || !testBody.ok) {
        setMessage({ kind: "err", text: testBody.error || "Invalid Gemini API key." });
        setBusy(false);
        return;
      }

      const saveRes = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: clean, scope }),
      });
      if (!saveRes.ok) {
        setMessage({ kind: "err", text: t("common.error") });
        setBusy(false);
        return;
      }
      setApiKey("");
      setMessage({ kind: "ok", text: t("settings.savedOk") });
      await reloadSettings();
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveKey() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearKey: true }),
      });
      await reloadSettings();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveModels() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          models: {
            fast: modelFast.trim(),
            deep: modelDeep.trim(),
            syllabus: modelSyllabus.trim(),
          },
        }),
      });
      if (res.ok) {
        setMessage({ kind: "ok", text: t("common.save") + " ✓" });
        await reloadSettings();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4">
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
          {loading || !info ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-accent" />
            </div>
          ) : (
            <>
              {/* Current key status */}
              <div
                className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 ${
                  info.hasKey ? "bg-ok-soft/50 border-ok/25" : "bg-warn-soft/60 border-warn/25"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {info.hasKey ? (
                    <CheckCircle2 className="w-4 h-4 text-ok shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-warn shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className={`text-xs font-semibold ${info.hasKey ? "text-ok" : "text-warn"}`}>
                      {t(`settings.status.${info.keySource}`)}
                    </p>
                    {info.maskedKey && (
                      <p className="text-[11px] text-muted font-mono truncate">{info.maskedKey}</p>
                    )}
                  </div>
                </div>

                {info.hasKey && info.keySource !== "env" && (
                  <button
                    type="button"
                    onClick={handleRemoveKey}
                    disabled={busy}
                    title={t("settings.removeKey")}
                    className="h-8 px-2.5 rounded-lg text-xs text-muted hover:text-bad hover:bg-bad-soft inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Add / update API key */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-ink">{t("settings.apiKey")}</label>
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

                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={t("settings.apiKeyPlaceholder")}
                  autoComplete="off"
                  className="w-full h-11 px-3.5 rounded-xl bg-panel-2 border border-transparent focus:border-accent focus:bg-panel outline-none text-sm font-mono"
                />

                <p className="text-[11px] text-muted leading-relaxed">{t("settings.apiKeyHint")}</p>

                {/* Storage scope selector */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setScope("cloud")}
                    className={`text-left p-3 rounded-2xl border transition-colors cursor-pointer ${
                      scope === "cloud"
                        ? "bg-accent-soft/45 border-accent text-ink"
                        : "bg-bg border-line text-muted hover:text-ink"
                    }`}
                  >
                    <p className="text-xs font-semibold">{t("settings.scopeCloud")}</p>
                    <p className="text-[11px] opacity-80 mt-0.5 leading-snug">{t("settings.scopeCloudHint")}</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScope("device")}
                    className={`text-left p-3 rounded-2xl border transition-colors cursor-pointer ${
                      scope === "device"
                        ? "bg-accent-soft/45 border-accent text-ink"
                        : "bg-bg border-line text-muted hover:text-ink"
                    }`}
                  >
                    <p className="text-xs font-semibold">{t("settings.scopeDevice")}</p>
                    <p className="text-[11px] opacity-80 mt-0.5 leading-snug">{t("settings.scopeDeviceHint")}</p>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleTestAndSave}
                  disabled={busy || !apiKey.trim()}
                  className="w-full h-11 rounded-xl bg-accent text-white text-sm font-medium inline-flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-45 cursor-pointer"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t("settings.testAndSave")}</span>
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

              {/* Collapsible Model Routing overrides */}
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
                      onClick={handleSaveModels}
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
