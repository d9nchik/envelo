"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Eye, Monitor, Moon, Sun, X } from "lucide-react";

export type ThemeChoice = "light" | "dark" | "system";

export function DisplayOptionsModal({
  open,
  onOpenChange,
  theme,
  progressBarsOn,
  differentiateWithoutColor,
  showDaysOfBuffering,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  theme: ThemeChoice;
  progressBarsOn: boolean;
  differentiateWithoutColor: boolean;
  showDaysOfBuffering: boolean;
  onApply: (next: {
    theme: ThemeChoice;
    progressBarsOn: boolean;
    differentiateWithoutColor: boolean;
    showDaysOfBuffering: boolean;
  }) => void;
}) {
  const [draftTheme, setDraftTheme] = useState<ThemeChoice>(theme);
  const [draftBars, setDraftBars] = useState(progressBarsOn);
  const [draftA11y, setDraftA11y] = useState(differentiateWithoutColor);
  const [draftBuffering, setDraftBuffering] = useState(showDaysOfBuffering);

  useEffect(() => {
    if (open) {
      setDraftTheme(theme);
      setDraftBars(progressBarsOn);
      setDraftA11y(differentiateWithoutColor);
      setDraftBuffering(showDaysOfBuffering);
    }
  }, [open, theme, progressBarsOn, differentiateWithoutColor, showDaysOfBuffering]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onApply({
      theme: draftTheme,
      progressBarsOn: draftBars,
      differentiateWithoutColor: draftA11y,
      showDaysOfBuffering: draftBuffering,
    });
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold text-slate-900">
              Display Options
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <form onSubmit={handleSave} className="space-y-5">
            {/* Theme (FR-011) */}
            <div>
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Theme
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["light", "Default", Sun],
                    ["dark", "Dark", Moon],
                    ["system", "Match System", Monitor],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDraftTheme(id)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-semibold transition ${
                      draftTheme === id
                        ? "border-teal-600 bg-teal-50 text-teal-800"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Progress Bars (FR-012) */}
            <div>
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Progress Bars
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDraftBars(true)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    draftBars
                      ? "border-teal-600 bg-teal-50 text-teal-800"
                      : "border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  Progress Bars On
                </button>
                <button
                  type="button"
                  onClick={() => setDraftBars(false)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    !draftBars
                      ? "border-teal-600 bg-teal-50 text-teal-800"
                      : "border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  Progress Bars Off
                </button>
              </div>
            </div>

            {/* Accessible Balance Style (FR-013, NFR-012) */}
            <div>
              <span className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Eye className="h-3.5 w-3.5" />
                Balance Style
              </span>
              <div className="space-y-2 text-xs">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 hover:bg-slate-50">
                  <input
                    type="radio"
                    name="balance-style"
                    checked={!draftA11y}
                    onChange={() => setDraftA11y(false)}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-semibold text-slate-900">Default</div>
                    <div className="text-slate-500">
                      Color-coded green, yellow, red, and grey pills.
                    </div>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 hover:bg-slate-50">
                  <input
                    type="radio"
                    name="balance-style"
                    checked={draftA11y}
                    onChange={() => setDraftA11y(true)}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-semibold text-slate-900">
                      Differentiate Without Color
                    </div>
                    <div className="text-slate-500">
                      Adds distinct icons and borders to positive (✓), warning
                      (!), and overspent (✕) pills for colorblind accessibility.
                    </div>
                  </div>
                </label>
              </div>
            </div>

            {/* Days of Buffering Header Chip (FR-119) */}
            <div>
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Plan Header Metrics
              </span>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-xs hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={draftBuffering}
                  onChange={(e) => setDraftBuffering(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <div>
                  <div className="font-semibold text-slate-900">
                    Show Days of Buffering Chip
                  </div>
                  <div className="text-slate-500">
                    Displays your liquid cash runway in days (6-month average
                    daily outflow) right inside the Plan header.
                  </div>
                </div>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="submit"
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
              >
                Apply
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
