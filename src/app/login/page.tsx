"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, ArrowRight, BookOpen } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { LangSwitch } from "@/components/ui/LangSwitch";
import { Suspense } from "react";

function LoginForm() {
  const { t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!passcode.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      if (!res.ok) {
        setError(t("login.wrong"));
        setBusy(false);
        return;
      }
      const next = searchParams.get("next");
      const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
      router.replace(target);
      router.refresh();
    } catch {
      setError(t("common.error"));
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center p-6 bg-bg safe-pad">
      <div className="fixed top-4 right-4">
        <LangSwitch size="md" />
      </div>

      <div className="w-full max-w-sm rounded-3xl bg-panel border border-line shadow-sm p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-2xl bg-accent flex items-center justify-center text-white">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">{t("app.name")}</h1>
            <p className="text-xs text-muted">{t("app.tagline")}</p>
          </div>
        </div>

        <h2 className="text-lg font-medium text-ink mb-1">{t("login.title")}</h2>
        <p className="text-sm text-muted mb-6">{t("login.subtitle")}</p>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="relative">
            <Lock className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={t("login.passcode")}
              autoFocus
              autoComplete="current-password"
              className="w-full h-12 pl-10 pr-4 rounded-2xl bg-panel-2 border border-transparent focus:border-accent focus:bg-panel outline-none text-base transition-colors"
            />
          </div>

          {error && <p className="text-sm text-bad px-1">{error}</p>}

          <button
            type="submit"
            disabled={busy || !passcode.trim()}
            className="w-full h-12 rounded-2xl bg-accent text-white font-medium flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50 transition-opacity cursor-pointer"
          >
            <span>{busy ? t("common.loading") : t("login.submit")}</span>
            {!busy && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
