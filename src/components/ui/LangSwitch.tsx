"use client";

import { useI18n } from "@/lib/i18n/provider";
import type { Locale } from "@/lib/i18n/messages";

export function LangSwitch({
  value,
  onChange,
  size = "sm",
}: {
  value?: Locale;
  onChange?: (l: Locale) => void;
  size?: "sm" | "md";
}) {
  const { locale, setLocale } = useI18n();
  const active = value ?? locale;
  const pick = onChange ?? setLocale;
  const h = size === "md" ? "h-10 text-sm px-3" : "h-8 text-xs px-2.5";

  return (
    <div className="inline-flex rounded-full bg-panel-2 p-0.5 border border-line" role="group" aria-label="Language">
      {(["en", "th"] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => pick(l)}
          className={`${h} rounded-full font-medium transition-colors cursor-pointer ${
            active === l ? "bg-panel text-ink shadow-xs" : "text-muted hover:text-ink"
          }`}
        >
          {l === "en" ? "EN" : "ไทย"}
        </button>
      ))}
    </div>
  );
}
