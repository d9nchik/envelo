"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, Trash2, X } from "lucide-react";
import type {
  CategoryGroupBudgetDTO,
  FocusedViewDTO,
  PlanDTO,
} from "@/lib/types";
import { apiFetch } from "@/lib/client-api";

function SortableViewItem({
  view,
  active,
  onSelect,
  onDelete,
}: {
  view: FocusedViewDTO;
  active: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: view.id });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
      }}
      onClick={onSelect}
      className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-lg px-2 py-2 ${
        active
          ? "bg-teal-50 font-semibold text-teal-800"
          : "hover:bg-slate-50"
      }`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <button
          type="button"
          aria-label={`Reorder ${view.name}`}
          onClick={(e) => e.stopPropagation()}
          {...attributes}
          {...listeners}
          className="cursor-grab text-slate-300 hover:text-slate-600 active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <span className="truncate">
          {view.icon ? `${view.icon} ` : ""}
          {view.name}
        </span>
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        className="shrink-0 text-slate-400 hover:text-red-600"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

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
  const [orderedViews, setOrderedViews] = useState<FocusedViewDTO[]>(views);
  const [editingId, setEditingId] = useState<string | "new">("new");
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("📌");
  const [selectedCatIds, setSelectedCatIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  useEffect(() => {
    setOrderedViews(views);
  }, [views]);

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

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = orderedViews.findIndex((v) => v.id === active.id);
    const newIdx = orderedViews.findIndex((v) => v.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;

    const next = arrayMove(orderedViews, oldIdx, newIdx);
    setOrderedViews(next);
    await apiFetch(`/api/plans/${plan.id}/focused-views`, {
      method: "PATCH",
      body: JSON.stringify({ viewOrder: next.map((v) => v.id) }),
    });
    await onSaved();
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
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[82vh] w-[94vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <Dialog.Title className="text-lg font-semibold text-slate-900">
              Manage Custom Focused Views
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Existing Custom Views (Sortable via DnD — FR-093) */}
            <div className="w-56 overflow-y-auto border-r border-slate-200 p-3 text-xs">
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

              {orderedViews.length === 0 ? (
                <p className="px-2 py-4 text-center text-slate-400">
                  No custom views yet
                </p>
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={orderedViews.map((v) => v.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className="space-y-1">
                      {orderedViews.map((v) => (
                        <SortableViewItem
                          key={v.id}
                          view={v}
                          active={editingId === v.id}
                          onSelect={() => selectForEdit(v)}
                          onDelete={() => handleDelete(v.id)}
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              )}
              {orderedViews.length > 1 && (
                <p className="mt-3 px-1 text-[10px] text-slate-400">
                  Drag handles to reorder pills in the Plan toolbar.
                </p>
              )}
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
