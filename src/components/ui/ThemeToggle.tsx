"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/lib/theme/provider";

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={theme === "dark" ? "Light mode" : "Dark mode"}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      className="w-9 h-9 rounded-full border border-line bg-panel hover:bg-panel-2 flex items-center justify-center text-muted hover:text-ink cursor-pointer shrink-0 transition-colors"
    >
      {theme === "dark" ? <Sun className="w-4 h-4 text-warn" /> : <Moon className="w-4 h-4" />}
    </button>
  );
}
