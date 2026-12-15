"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-dvh bg-bg flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl bg-panel border border-line shadow-sm p-6 space-y-4">
        <h2 className="text-lg font-semibold text-ink">Something went wrong</h2>
        <p className="text-xs text-muted leading-relaxed break-words">
          {error?.message || "A server error occurred while loading GLAN."}
        </p>
        {error?.digest && (
          <p className="text-[11px] font-mono text-muted">Error ID: {error.digest}</p>
        )}
        <button
          type="button"
          onClick={reset}
          className="h-10 px-4 rounded-xl bg-accent text-white text-xs font-medium cursor-pointer"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
