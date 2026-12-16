"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Eraser, Pen, Undo2, Trash2, Maximize2, Minimize2 } from "lucide-react";
import { useTheme } from "@/lib/theme/provider";

export interface ScratchStroke {
  color: string; // "ink" | hex
  width: number;
  eraser?: boolean;
  points: { x: number; y: number }[];
}

const PEN_COLORS = [
  { id: "ink", label: "Ink", light: "#1f1f1f", dark: "#eef1f6" },
  { id: "#0b57d0", label: "Blue", light: "#0b57d0", dark: "#6da3ff" },
  { id: "#c5221f", label: "Red", light: "#c5221f", dark: "#f28b82" },
  { id: "#188038", label: "Green", light: "#188038", dark: "#6dd58c" },
] as const;

export function QuizScratchpad({
  strokes,
  onChange,
}: {
  strokes: ScratchStroke[];
  onChange: (next: ScratchStroke[]) => void;
}) {
  const { theme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const drawingRef = useRef<ScratchStroke | null>(null);

  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [color, setColor] = useState<string>("ink");
  const [tall, setTall] = useState(false);

  const heightPx = tall ? 360 : 220;

  function resolveColor(c: string): string {
    const found = PEN_COLORS.find((p) => p.id === c);
    if (found) return theme === "dark" ? found.dark : found.light;
    return c;
  }

  function redraw(list: ScratchStroke[], active?: ScratchStroke | null) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Subtle dot grid
    ctx.fillStyle = theme === "dark" ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.09)";
    const step = 22;
    for (let x = step; x < w; x += step) {
      for (let y = step; y < h; y += step) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

    const all = active ? [...list, active] : list;
    for (const s of all) {
      if (s.points.length === 0) continue;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = s.width;
      if (s.eraser) {
        ctx.globalCompositeOperation = "destination-out";
        ctx.strokeStyle = "rgba(0,0,0,1)";
      } else {
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = resolveColor(s.color);
      }
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      if (s.points.length === 1) {
        ctx.lineTo(s.points[0].x + 0.1, s.points[0].y + 0.1);
      } else {
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x, s.points[i].y);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  useEffect(() => {
    redraw(strokes);
    const onResize = () => redraw(strokes);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes, theme, tall]);

  function getPoint(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function handlePointerDown(e: PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getPoint(e);
    const width = tool === "eraser" ? 18 : e.pointerType === "pen" ? Math.max(1.8, (e.pressure || 0.5) * 4) : 2.5;
    drawingRef.current = {
      color,
      width,
      eraser: tool === "eraser",
      points: [pt],
    };
    redraw(strokes, drawingRef.current);
  }

  function handlePointerMove(e: PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    drawingRef.current.points.push(getPoint(e));
    redraw(strokes, drawingRef.current);
  }

  function finishStroke() {
    if (!drawingRef.current) return;
    const finished = drawingRef.current;
    drawingRef.current = null;
    onChange([...strokes, finished]);
  }

  return (
    <div ref={wrapRef} className="rounded-2xl border border-line bg-bg overflow-hidden">
      <div className="px-2.5 py-1.5 border-b border-line flex items-center justify-between gap-2 bg-panel-2/60">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTool("pen")}
            title="Pen"
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
              tool === "pen" ? "bg-accent text-white" : "text-muted hover:text-ink hover:bg-panel"
            }`}
          >
            <Pen className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTool("eraser")}
            title="Eraser"
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
              tool === "eraser" ? "bg-accent text-white" : "text-muted hover:text-ink hover:bg-panel"
            }`}
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-line mx-1" />

          {PEN_COLORS.map((p) => {
            const swatch = theme === "dark" ? p.dark : p.light;
            const active = tool === "pen" && color === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setTool("pen");
                  setColor(p.id);
                }}
                title={p.label}
                className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer ${
                  active ? "ring-2 ring-accent ring-offset-1 ring-offset-panel" : ""
                }`}
              >
                <span className="w-4 h-4 rounded-full" style={{ background: swatch }} />
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => strokes.length > 0 && onChange(strokes.slice(0, -1))}
            disabled={strokes.length === 0}
            title="Undo"
            className="w-8 h-8 rounded-lg text-muted hover:text-ink hover:bg-panel disabled:opacity-35 flex items-center justify-center cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChange([])}
            disabled={strokes.length === 0}
            title="Clear scratchpad"
            className="w-8 h-8 rounded-lg text-muted hover:text-bad hover:bg-bad-soft disabled:opacity-35 flex items-center justify-center cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTall((v) => !v)}
            title={tall ? "Compact" : "Expand"}
            className="w-8 h-8 rounded-lg text-muted hover:text-ink hover:bg-panel flex items-center justify-center cursor-pointer"
          >
            {tall ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      <canvas
        ref={canvasRef}
        style={{ height: `${heightPx}px` }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        className="w-full block touch-none cursor-crosshair bg-panel"
      />
    </div>
  );
}
