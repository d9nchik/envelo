"use client";

import React, { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Copy, Download, Eye, EyeOff, Share2, X } from "lucide-react";

export interface ShareProgressCardConfig {
  eyebrow: string;
  title: string;
  subtitle: string;
  headlineMetric: string;
  headlinePctOnly: string;
  stats: Array<{
    label: string;
    value: string;
    pctValue: string;
  }>;
  series: number[];
  seriesLabel: string;
  accentHex?: string;
}

export function ShareProgressModal({
  open,
  onOpenChange,
  config,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: ShareProgressCardConfig;
}) {
  const [hideAmounts, setHideAmounts] = useState(true);
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 1080;
    const H = 640;
    canvas.width = W;
    canvas.height = H;

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0f172a");
    bg.addColorStop(1, "#134e4a");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle accent glow
    const glow = ctx.createRadialGradient(W * 0.82, H * 0.18, 20, W * 0.82, H * 0.18, 380);
    glow.addColorStop(0, "rgba(45, 212, 191, 0.25)");
    glow.addColorStop(1, "rgba(45, 212, 191, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Brand badge
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.beginPath();
    ctx.roundRect(56, 48, 176, 38, 19);
    ctx.fill();
    ctx.fillStyle = "#5eead4";
    ctx.font = "700 18px system-ui, -apple-system, sans-serif";
    ctx.fillText("ENVELO PROGRESS", 76, 73);

    // Eyebrow & Title
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 18px system-ui, -apple-system, sans-serif";
    ctx.fillText(config.eyebrow.toUpperCase(), 56, 132);

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 40px system-ui, -apple-system, sans-serif";
    ctx.fillText(config.title, 56, 180);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "500 20px system-ui, -apple-system, sans-serif";
    ctx.fillText(config.subtitle, 56, 214);

    // Headline Metric
    const mainVal = hideAmounts ? config.headlinePctOnly : config.headlineMetric;
    ctx.fillStyle = "#5eead4";
    ctx.font = "800 64px system-ui, -apple-system, sans-serif";
    ctx.fillText(mainVal, 56, 298);

    // Mini sparkline chart box
    const chartX = 56;
    const chartY = 336;
    const chartW = W - 112;
    const chartH = 152;
    ctx.fillStyle = "rgba(15, 23, 42, 0.45)";
    ctx.beginPath();
    ctx.roundRect(chartX, chartY, chartW, chartH, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const pts = config.series;
    if (pts.length >= 2) {
      const minV = Math.min(...pts);
      const maxV = Math.max(...pts);
      const span = maxV - minV || 1;
      const padX = 28;
      const padY = 26;
      const innerW = chartW - padX * 2;
      const innerH = chartH - padY * 2;

      const getX = (i: number) => chartX + padX + (i / (pts.length - 1)) * innerW;
      const getY = (v: number) =>
        chartY + padY + innerH - ((v - minV) / span) * innerH;

      // Area fill
      ctx.beginPath();
      ctx.moveTo(getX(0), chartY + chartH - padY);
      pts.forEach((v, i) => ctx.lineTo(getX(i), getY(v)));
      ctx.lineTo(getX(pts.length - 1), chartY + chartH - padY);
      ctx.closePath();
      const areaGrad = ctx.createLinearGradient(0, chartY, 0, chartY + chartH);
      areaGrad.addColorStop(0, "rgba(45, 212, 191, 0.35)");
      areaGrad.addColorStop(1, "rgba(45, 212, 191, 0.02)");
      ctx.fillStyle = areaGrad;
      ctx.fill();

      // Line stroke
      ctx.beginPath();
      pts.forEach((v, i) => {
        if (i === 0) ctx.moveTo(getX(i), getY(v));
        else ctx.lineTo(getX(i), getY(v));
      });
      ctx.strokeStyle = config.accentHex ?? "#2dd4bf";
      ctx.lineWidth = 4;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();

      // End dot
      const lastX = getX(pts.length - 1);
      const lastY = getY(pts[pts.length - 1]!);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(lastX, lastY, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 14px system-ui, -apple-system, sans-serif";
    ctx.fillText(config.seriesLabel, chartX + 18, chartY + 24);

    // Bottom stat tiles
    const statCount = Math.max(1, config.stats.length);
    const gap = 20;
    const tileW = (W - 112 - gap * (statCount - 1)) / statCount;
    config.stats.forEach((st, idx) => {
      const tx = 56 + idx * (tileW + gap);
      const ty = 512;
      ctx.fillStyle = "rgba(255,255,255,0.08)";
      ctx.beginPath();
      ctx.roundRect(tx, ty, tileW, 84, 14);
      ctx.fill();

      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 14px system-ui, -apple-system, sans-serif";
      ctx.fillText(st.label.toUpperCase(), tx + 18, ty + 30);

      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 24px system-ui, -apple-system, sans-serif";
      ctx.fillText(hideAmounts ? st.pctValue : st.value, tx + 18, ty + 64);
    });
  }, [open, hideAmounts, config]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `envelo-progress-${Date.now()}.png`;
    a.click();
  };

  const handleCopy = async () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ClipboardItem === "undefined") return;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": blob }),
        ]);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        // Ignore clipboard permission errors
      }
    }, "image/png");
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[94vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Share2 className="h-4 w-4 text-teal-600" />
              Share Your Progress
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="mb-4 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="font-medium text-slate-700">
              Hide exact currency amounts (show % progress only)
            </span>
            <button
              type="button"
              onClick={() => setHideAmounts((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-semibold transition ${
                hideAmounts
                  ? "bg-teal-600 text-white"
                  : "border border-slate-300 bg-white text-slate-700"
              }`}
            >
              {hideAmounts ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  Amounts Hidden
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  Showing Amounts
                </>
              )}
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900 shadow-inner">
            <canvas
              ref={canvasRef}
              className="h-auto w-full"
            />
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied PNG
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Image
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <Download className="h-3.5 w-3.5" />
              Download PNG
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
