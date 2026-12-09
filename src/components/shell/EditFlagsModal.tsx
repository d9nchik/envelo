"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Flag, X } from "lucide-react";
import { FLAG_COLORS, type FlagColor, type PlanDTO } from "@/lib/types";
import { apiFetch } from "@/lib/client-api";

export const FLAG_COLOR_STYLES: Record<
  FlagColor,
  { text: string; bg: string; dot: string }
> = {
  red: { text: "text-red-600", bg: "bg-red-100", dot: "bg-red-500" },
  orange: { text: "text-orange-600", bg: "bg-orange-100", dot: "bg-orange-500" },
  yellow: { text: "text-amber-600", bg: "bg-amber-100", dot: "bg-amber-400" },
  green: { text: "text-emerald-600", bg: "bg-emerald-100", dot: "bg-emerald-500" },
  blue: { text: "text-blue-600", bg: "bg-blue-100", dot: "bg-blue-500" },
  purple: { text: "text-purple-600", bg: "bg-purple-100", dot: "bg-purple-500" },
};

export function EditFlagsModal({
  open,
  onOpenChange,
  plan,
  flagLabels,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  flagLabels: Record<FlagColor, string>;
  onSaved: (labels: Record<FlagColor, string>) => void;
}) {
  const [draft, setDraft] = useState<Record<FlagColor, string>>(flagLabels);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setDraft(flagLabels);
  }, [open, flagLabels]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ labels: Record<FlagColor, string> }>(
        `/api/plans/${plan.id}/flags`,
        {
          method: "PUT",
          body: JSON.stringify({ labels: draft }),
        },
      );
      onSaved(res.labels);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <Flag className="h-4 w-4 text-teal-600" />
              Edit Flags
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <form onSubmit={handleSave} className="space-y-3">
            {FLAG_COLORS.map((color, idx) => (
              <div key={color} className="flex items-center gap-3">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${FLAG_COLOR_STYLES[color].bg} ${FLAG_COLOR_STYLES[color].text}`}
                >
                  <Flag className="h-3.5 w-3.5 fill-current" />
                </span>
                <input
                  type="text"
                  value={draft[color]}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, [color]: e.target.value }))
                  }
                  maxLength={40}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
                />
                <span className="w-12 text-right font-mono text-[11px] text-slate-400">
                  ⇧F {idx + 1}
                </span>
              </div>
            ))}

            <div className="flex justify-end gap-2 pt-3">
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
                disabled={saving}
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {saving ? "Saving..." : "Done"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
