"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Plus, Trash2, X } from "lucide-react";
import type {
  CategoryGroupBudgetDTO,
  FocusedViewDTO,
  PlanDTO,
} from "@/lib/types";
import { apiFetch } from "@/lib/client-api";

export function FocusedViewsModal({
  open,
  onOpenChange,
  plan,
  groups,
  views,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  groups: CategoryGroupBudgetDTO[];
  views: FocusedViewDTO[];
  onSaved: () => Promise<void>;
}) {
  const [editingId, setEditingId] = useState<string | "new">("new");
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("📌");
  const [selectedCatIds, setSelectedCatIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEditingId("new");
    setName("");
    setIcon("📌");
    setSelectedCatIds([]);
  }, [open]);

  const selectForEdit = (v: FocusedViewDTO) => {
    setEditingId(v.id);
    setName(v.name);
    setIcon(v.icon ?? "");
    setSelectedCatIds(v.categoryIds);
  };

  const toggleCat = (id: string) => {
    setSelectedCatIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleGroup = (g: CategoryGroupBudgetDTO) => {
    const ids = g.categories.map((c) => c.id);
    const allChecked = ids.every((id) => selectedCatIds.includes(id));
    if (allChecked) {
      setSelectedCatIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedCatIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      if (editingId === "new") {
        await apiFetch(`/api/plans/${plan.id}/focused-views`, {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            icon: icon.trim() || null,
            categoryIds: selectedCatIds,
          }),
        });
      } else {
        await apiFetch(`/api/plans/${plan.id}/focused-views/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: name.trim(),
            icon: icon.trim() || null,
            categoryIds: selectedCatIds,
          }),
        });
      }
      await onSaved();
      setEditingId("new");
      setName("");
      setSelectedCatIds([]);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (viewId: string) => {
    await apiFetch(`/api/plans/${plan.id}/focused-views/${viewId}`, {
      method: "DELETE",
    });
    if (editingId === viewId) {
      setEditingId("new");
      setName("");
      setSelectedCatIds([]);
    }
    await onSaved();
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[82vh] w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <Dialog.Title className="text-lg font-semibold text-slate-900">
              Manage Custom Focused Views
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Existing Custom Views */}
            <div className="w-56 border-r border-slate-200 p-3 text-xs">
              <button
                type="button"
                onClick={() => {
                  setEditingId("new");
                  setName("");
                  setIcon("📌");
                  setSelectedCatIds([]);
                }}
                className="mb-2 inline-flex w-full items-center justify-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700"
              >
                <Plus className="h-3.5 w-3.5" />
                New View
              </button>

              <div className="space-y-1">
                {views.length === 0 ? (
                  <p className="px-2 py-4 text-center text-slate-400">
                    No custom views yet
                  </p>
                ) : (
                  views.map((v) => (
                    <div
                      key={v.id}
                      onClick={() => selectForEdit(v)}
                      className={`flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 ${
                        editingId === v.id
                          ? "bg-teal-50 font-semibold text-teal-800"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <span className="truncate">
                        {v.icon ? `${v.icon} ` : ""}
                        {v.name}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(v.id);
                        }}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Editor */}
            <form
              onSubmit={handleSave}
              className="flex flex-1 flex-col overflow-hidden p-5"
            >
              <div className="mb-4 flex gap-2">
                <div className="w-16">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Icon
                  </label>
                  <input
                    type="text"
                    value={icon}
                    onChange={(e) => setIcon(e.target.value)}
                    maxLength={8}
                    className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-center text-sm"
                  />
                </div>
                <div className="flex-1">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    View Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Fixed Bills, Weekend Fun"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div className="mb-1 text-xs font-semibold text-slate-700">
                Categories Included ({selectedCatIds.length})
              </div>
              <div className="flex-1 overflow-y-auto rounded-xl border border-slate-200 p-3 text-xs">
                {groups.map((g) => (
                  <div key={g.id} className="mb-3">
                    <label className="flex cursor-pointer items-center gap-2 font-bold text-slate-800">
                      <input
                        type="checkbox"
                        checked={
                          g.categories.length > 0 &&
                          g.categories.every((c) => selectedCatIds.includes(c.id))
                        }
                        onChange={() => toggleGroup(g)}
                      />
                      {g.name}
                    </label>
                    <div className="mt-1 space-y-1 pl-5">
                      {g.categories.map((c) => (
                        <label
                          key={c.id}
                          className="flex cursor-pointer items-center gap-2 text-slate-600"
                        >
                          <input
                            type="checkbox"
                            checked={selectedCatIds.includes(c.id)}
                            onChange={() => toggleCat(c.id)}
                          />
                          {c.name}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Close
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={saving || !name.trim()}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {editingId === "new" ? "Create View" : "Update View"}
                </button>
              </div>
            </form>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
