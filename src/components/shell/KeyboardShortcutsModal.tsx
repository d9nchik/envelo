"use client";

import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Keyboard, X } from "lucide-react";

const SECTIONS: Array<{
  title: string;
  items: Array<[string, string]>;
}> = [
  {
    title: "Universal",
    items: [
      ["Open Keyboard Shortcuts", "?"],
      ["Expand / Collapse Sidebar", "Shift + ."],
      ["Select All", "⌘A / Ctrl+A"],
      ["Deselect All / Close Modal", "Escape"],
      ["Inline Math Calculator", "+  -  * (or x)  /"],
      ["Undo", "⌘Z / Ctrl+Z"],
      ["Redo", "⌘⇧Z / Ctrl+Shift+Z"],
    ],
  },
  {
    title: "Plan (Budget)",
    items: [
      ["Snooze Target for Current Month", "Shift + Z"],
      ["Collapse / Expand All Groups", "⌘↑ / ⌘↓"],
      ["Move Between Plan Rows", "↑ / ↓"],
      ["Select Multiple Categories", "Shift + ↑ / ↓"],
    ],
  },
  {
    title: "Account Register",
    items: [
      ["Add New Transaction", "Shift + N"],
      ["Move Focus Between Rows", "↑ / ↓"],
      ["Extend Row Selection", "Shift + ↑ / ↓"],
      ["Range Select Rows", "Shift + Click"],
      ["Approve / Approve All / Reject", "A  /  Shift + L  /  Shift + R"],
      ["Categorize / Split", "K  /  S"],
      ["Enter Scheduled Now", "E"],
      ["Match / Unmatch", "M  /  Shift + U"],
      ["Toggle Cleared State", "C"],
      ["Duplicate Transaction", "Shift + D"],
      ["Set Flag (None..Purple)", "Shift + F then 0–6"],
      ["Make Repeating", "Shift + T"],
      ["Delete Selected", "Delete / Backspace"],
      ["Reconcile Account", "Shift + E"],
      ["Focus Search Bar", "⌘⇧F / Ctrl+Shift+F"],
    ],
  },
  {
    title: "Date Input",
    items: [
      ["+1 Day / -1 Day", "+  /  -"],
      ["Today", "T"],
      ["First / Last Day of Month", "M  /  Shift + M"],
      ["First / Last Day of Year", "Y  /  Shift + Y"],
    ],
  },
];

export function KeyboardShortcutsModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-full max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <Keyboard className="h-5 w-5 text-teal-600" />
              Keyboard Shortcuts
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {SECTIONS.map((sec) => (
              <div key={sec.title}>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-teal-700">
                  {sec.title}
                </h3>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {sec.items.map(([label, keys]) => (
                    <div
                      key={label}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <span className="text-slate-700">{label}</span>
                      <kbd className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                        {keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
