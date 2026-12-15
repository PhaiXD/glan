"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

const ExcalidrawCanvas = dynamic(() => import("./ExcalidrawCanvas"), {
  ssr: false,
  loading: () => (
    <div className="h-full flex items-center justify-center text-muted gap-2 text-xs">
      <Loader2 className="w-4 h-4 animate-spin text-accent" />
      <span>Loading whiteboard…</span>
    </div>
  ),
});

export function WhiteboardPanel() {
  return <ExcalidrawCanvas />;
}
