"use client";

import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Repeat, X } from "lucide-react";
import {
  SCHEDULED_FREQUENCY_LABELS,
  type ScheduledFrequency,
} from "@/domain/scheduled-dates";

const REPEAT_OPTIONS = (
  Object.entries(SCHEDULED_FREQUENCY_LABELS) as Array<[ScheduledFrequency, string]>
).filter(([k]) => k !== "never");

export function MakeRepeatingModal({
  open,
  onOpenChange,
  selectedCount,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCount: number;
  onConfirm: (frequency: ScheduledFrequency) => Promise<void>;
}) {
  const [frequency, setFrequency] = useState<ScheduledFrequency>("monthly");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onConfirm(frequency);
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[92vw] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Repeat className="h-4 w-4 text-teal-600" />
              Make Repeating ({selectedCount})
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <p className="text-slate-600">
              Create scheduled repeating transactions for all{" "}
              <strong>{selectedCount}</strong> selected transaction
              {selectedCount === 1 ? "" : "s"} starting from their next
              occurrence.
            </p>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Repeat Frequency
              </label>
              <select
                value={frequency}
                onChange={(e) =>
                  setFrequency(e.target.value as ScheduledFrequency)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {REPEAT_OPTIONS.map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {busy ? "Creating..." : "Create Repeating"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
