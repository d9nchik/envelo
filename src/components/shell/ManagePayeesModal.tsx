"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ExternalLink,
  GitMerge,
  Plus,
  Redo2,
  Search,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type {
  CategoryOptionDTO,
  PayeeAutoCategorizeMode,
  PayeeDetailDTO,
  PlanDTO,
} from "@/lib/types";
import { apiFetch, ApiError } from "@/lib/client-api";
import { useConfirm, usePrompt, useToast } from "@/components/ui/UiFeedbackProvider";

interface PayeeHistoryEntry {
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export function ManagePayeesModal({
  open,
  onOpenChange,
  plan,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  onChanged: () => void;
}) {
  const router = useRouter();
  const { confirm } = useConfirm();
  const prompt = usePrompt();
  const { toast } = useToast();

  const [payees, setPayees] = useState<PayeeDetailDTO[]>([]);
  const [categories, setCategories] = useState<CategoryOptionDTO[]>([]);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [newRuleType, setNewRuleType] = useState<
    "equals" | "contains" | "starts_with" | "ends_with"
  >("contains");
  const [newRuleValue, setNewRuleValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [undoStack, setUndoStack] = useState<PayeeHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<PayeeHistoryEntry[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);

  const load = useCallback(async () => {
    const [pRes, cRes] = await Promise.all([
      apiFetch<{ payees: PayeeDetailDTO[] }>(
        `/api/plans/${plan.id}/payees?detailed=true`,
      ),
      apiFetch<{ categories: CategoryOptionDTO[] }>(
        `/api/plans/${plan.id}/categories`,
      ),
    ]);
    setPayees(pRes.payees);
    setCategories(cRes.categories.filter((c) => !c.isCreditCardPayment));
  }, [plan.id]);

  useEffect(() => {
    if (open) {
      setError(null);
      setSelectedIds([]);
      setUndoStack([]);
      setRedoStack([]);
      load();
    }
  }, [open, load]);

  const activePayee = useMemo(
    () => payees.find((p) => p.id === activeId) ?? null,
    [payees, activeId],
  );

  useEffect(() => {
    setNameDraft(activePayee?.name ?? "");
  }, [activePayee?.id, activePayee?.name]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payees.filter((p) => !q || p.name.toLowerCase().includes(q));
  }, [payees, search]);

  const regularPayees = filtered.filter((p) => !p.isTransferPayee);
  const transferPayees = filtered.filter((p) => p.isTransferPayee);

  const pushHistory = (entry: PayeeHistoryEntry) => {
    setUndoStack((prev) => [...prev.slice(-24), entry]);
    setRedoStack([]);
  };

  const handleUndoRef = React.useRef<() => Promise<void>>(async () => {});
  const handleRedoRef = React.useRef<() => Promise<void>>(async () => {});

  const handleUndo = async () => {
    if (historyBusy || undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1]!;
    setHistoryBusy(true);
    setError(null);
    try {
      await entry.undo();
      setUndoStack((prev) => prev.slice(0, -1));
      setRedoStack((prev) => [...prev, entry]);
      await load();
      onChanged();
      toast({ title: `Undid: ${entry.label}`, tone: "info" });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Undo failed");
    } finally {
      setHistoryBusy(false);
    }
  };

  const handleRedo = async () => {
    if (historyBusy || redoStack.length === 0) return;
    const entry = redoStack[redoStack.length - 1]!;
    setHistoryBusy(true);
    setError(null);
    try {
      await entry.redo();
      setRedoStack((prev) => prev.slice(0, -1));
      setUndoStack((prev) => [...prev, entry]);
      await load();
      onChanged();
      toast({ title: `Redid: ${entry.label}`, tone: "info" });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Redo failed");
    } finally {
      setHistoryBusy(false);
    }
  };

  useEffect(() => {
    handleUndoRef.current = handleUndo;
    handleRedoRef.current = handleRedo;
  });

  // FR-142: Capture Cmd+Z / Cmd+Shift+Z inside ManagePayeesModal so it never leaks to PlanProvider
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (inInput) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (e.shiftKey) {
          void handleRedoRef.current();
        } else {
          void handleUndoRef.current();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  const handleRename = async () => {
    if (
      !activePayee ||
      !nameDraft.trim() ||
      nameDraft.trim() === activePayee.name
    ) {
      return;
    }
    const prevName = activePayee.name;
    const nextName = nameDraft.trim();
    const payeeId = activePayee.id;
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/payees/${payeeId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: nextName }),
      });
      pushHistory({
        label: `Rename "${prevName}" → "${nextName}"`,
        undo: async () => {
          await apiFetch(`/api/plans/${plan.id}/payees/${payeeId}`, {
            method: "PATCH",
            body: JSON.stringify({ name: prevName }),
          });
        },
        redo: async () => {
          await apiFetch(`/api/plans/${plan.id}/payees/${payeeId}`, {
            method: "PATCH",
            body: JSON.stringify({ name: nextName }),
          });
        },
      });
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Rename failed");
    }
  };

  const handleUpdateField = async (
    payee: PayeeDetailDTO,
    patch: {
      autoCategoryId?: string | null;
      autoCategorizeMode?: PayeeAutoCategorizeMode;
      includeInList?: boolean;
    },
    label: string,
  ) => {
    const prevPatch = {
      ...(patch.autoCategoryId !== undefined
        ? { autoCategoryId: payee.autoCategoryId }
        : {}),
      ...(patch.autoCategorizeMode !== undefined
        ? { autoCategorizeMode: payee.autoCategorizeMode ?? "history" }
        : {}),
      ...(patch.includeInList !== undefined
        ? { includeInList: payee.includeInList }
        : {}),
    };
    const payeeId = payee.id;
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/payees/${payeeId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      pushHistory({
        label,
        undo: async () => {
          await apiFetch(`/api/plans/${plan.id}/payees/${payeeId}`, {
            method: "PATCH",
            body: JSON.stringify(prevPatch),
          });
        },
        redo: async () => {
          await apiFetch(`/api/plans/${plan.id}/payees/${payeeId}`, {
            method: "PATCH",
            body: JSON.stringify(patch),
          });
        },
      });
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Update failed");
    }
  };

  const handleDelete = async (payee: PayeeDetailDTO) => {
    const ok = await confirm({
      title: `Delete "${payee.name}"?`,
      description:
        payee.transactionCount > 0
          ? `This payee is used by ${payee.transactionCount} transaction${payee.transactionCount === 1 ? "" : "s"}. Deleting it will remove the payee from those transactions while preserving their amounts, categories, and memos.`
          : "This unused payee and any of its renaming rules will be permanently deleted.",
      confirmLabel: "Delete Payee",
      tone: "danger",
    });
    if (!ok) return;

    setError(null);
    try {
      const res = await apiFetch<{ ok: boolean; snapshot?: unknown }>(
        `/api/plans/${plan.id}/payees/${payee.id}`,
        { method: "DELETE" },
      );
      if (res.snapshot) {
        let currentSnapshot = res.snapshot;
        pushHistory({
          label: `Delete "${payee.name}"`,
          undo: async () => {
            await apiFetch(`/api/plans/${plan.id}/payees`, {
              method: "POST",
              body: JSON.stringify({
                action: "restore",
                snapshot: currentSnapshot,
              }),
            });
          },
          redo: async () => {
            const reDel = await apiFetch<{ ok: boolean; snapshot?: unknown }>(
              `/api/plans/${plan.id}/payees/${payee.id}`,
              { method: "DELETE" },
            );
            if (reDel.snapshot) currentSnapshot = reDel.snapshot;
          },
        });
      }
      if (activeId === payee.id) setActiveId(null);
      setSelectedIds((prev) => prev.filter((id) => id !== payee.id));
      await load();
      onChanged();
      toast({ title: `Deleted payee "${payee.name}"`, tone: "success" });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Delete failed");
    }
  };

  const handleCombine = async () => {
    if (selectedIds.length < 2) return;
    const targetId = selectedIds[0]!;
    const sourceIds = selectedIds.slice(1);
    const totalCount = selectedIds.length;
    const targetPayee = payees.find((p) => p.id === targetId);
    const mergedName = await prompt({
      title: `Combine ${totalCount} Payees`,
      description:
        "All transactions, scheduled items, and renaming rules will be merged into one payee.",
      defaultValue: targetPayee?.name ?? "",
      placeholder: "Combined payee name",
      confirmLabel: "Combine Payees",
    });
    if (!mergedName || !mergedName.trim()) return;
    const finalName = mergedName.trim();
    setError(null);
    try {
      const res = await apiFetch<{ payees: PayeeDetailDTO[]; snapshot?: unknown }>(
        `/api/plans/${plan.id}/payees`,
        {
          method: "POST",
          body: JSON.stringify({
            action: "merge",
            targetPayeeId: targetId,
            sourcePayeeIds: sourceIds,
            newName: finalName,
          }),
        },
      );
      if (res.snapshot) {
        let currentSnapshot = res.snapshot;
        pushHistory({
          label: `Combine ${totalCount} payees into "${finalName}"`,
          undo: async () => {
            await apiFetch(`/api/plans/${plan.id}/payees`, {
              method: "POST",
              body: JSON.stringify({
                action: "unmerge",
                snapshot: currentSnapshot,
              }),
            });
          },
          redo: async () => {
            const reMerge = await apiFetch<{
              payees: PayeeDetailDTO[];
              snapshot?: unknown;
            }>(`/api/plans/${plan.id}/payees`, {
              method: "POST",
              body: JSON.stringify({
                action: "merge",
                targetPayeeId: targetId,
                sourcePayeeIds: sourceIds,
                newName: finalName,
              }),
            });
            if (reMerge.snapshot) currentSnapshot = reMerge.snapshot;
          },
        });
      }
      setSelectedIds([]);
      setActiveId(targetId);
      await load();
      onChanged();
      toast({
        title: `Combined ${totalCount} payees into "${finalName}"`,
        tone: "success",
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Merge failed");
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePayee || !newRuleValue.trim()) return;
    const payeeId = activePayee.id;
    const matchType = newRuleType;
    const matchValue = newRuleValue.trim();
    setError(null);
    try {
      const res = await apiFetch<{ rule?: { id: string } }>(
        `/api/plans/${plan.id}/payees/${payeeId}/rules`,
        {
          method: "POST",
          body: JSON.stringify({ matchType, matchValue }),
        },
      );
      let currentRuleId = res.rule?.id ?? null;
      pushHistory({
        label: `Add renaming rule "${matchValue}"`,
        undo: async () => {
          if (currentRuleId) {
            await apiFetch(
              `/api/plans/${plan.id}/payees/${payeeId}/rules?ruleId=${currentRuleId}`,
              { method: "DELETE" },
            );
          }
        },
        redo: async () => {
          const recreated = await apiFetch<{ rule?: { id: string } }>(
            `/api/plans/${plan.id}/payees/${payeeId}/rules`,
            {
              method: "POST",
              body: JSON.stringify({ matchType, matchValue }),
            },
          );
          currentRuleId = recreated.rule?.id ?? null;
        },
      });
      setNewRuleValue("");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add rule");
    }
  };

  const handleDeleteRule = async (
    payeeId: string,
    rule: {
      id: string;
      matchType: "equals" | "contains" | "starts_with" | "ends_with";
      matchValue: string;
    },
  ) => {
    let currentRuleId: string | null = rule.id;
    setError(null);
    try {
      await apiFetch(
        `/api/plans/${plan.id}/payees/${payeeId}/rules?ruleId=${rule.id}`,
        { method: "DELETE" },
      );
      pushHistory({
        label: `Remove renaming rule "${rule.matchValue}"`,
        undo: async () => {
          const recreated = await apiFetch<{ rule?: { id: string } }>(
            `/api/plans/${plan.id}/payees/${payeeId}/rules`,
            {
              method: "POST",
              body: JSON.stringify({
                matchType: rule.matchType,
                matchValue: rule.matchValue,
              }),
            },
          );
          currentRuleId = recreated.rule?.id ?? null;
        },
        redo: async () => {
          if (currentRuleId) {
            await apiFetch(
              `/api/plans/${plan.id}/payees/${payeeId}/rules?ruleId=${currentRuleId}`,
              { method: "DELETE" },
            );
          }
        },
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to remove rule");
    }
  };

  const handleShowTransactions = (payee: PayeeDetailDTO) => {
    onOpenChange(false);
    const searchToken = `payee:"${payee.name}"`;
    router.push(
      `/plans/${plan.id}/accounts?search=${encodeURIComponent(searchToken)}`,
    );
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const activeMode: PayeeAutoCategorizeMode =
    activePayee?.autoCategorizeMode ?? "history";

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex h-[82vh] w-full max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <Dialog.Title className="text-lg font-semibold text-slate-900">
              Manage Payees
            </Dialog.Title>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleUndo}
                disabled={historyBusy || undoStack.length === 0}
                title={
                  undoStack.length > 0
                    ? `Undo: ${undoStack[undoStack.length - 1]!.label}`
                    : "Nothing to undo"
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={historyBusy || redoStack.length === 0}
                title={
                  redoStack.length > 0
                    ? `Redo: ${redoStack[redoStack.length - 1]!.label}`
                    : "Nothing to redo"
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Redo2 className="h-3.5 w-3.5" />
                Redo
              </button>
              <Dialog.Close className="ml-1 rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </Dialog.Close>
            </div>
          </div>

          {error && (
            <div className="border-b border-red-200 bg-red-50 px-6 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Left List */}
            <div className="flex w-80 flex-col border-r border-slate-200">
              <div className="border-b border-slate-200 p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search payees..."
                    className="w-full rounded-lg border border-slate-200 py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
                {selectedIds.length >= 2 && (
                  <button
                    type="button"
                    onClick={handleCombine}
                    className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                  >
                    <GitMerge className="h-3.5 w-3.5" />
                    Combine {selectedIds.length} Payees
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-2 text-xs">
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Payees ({regularPayees.length})
                </div>
                {regularPayees.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => setActiveId(p.id)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 ${
                      activeId === p.id
                        ? "bg-teal-50 font-semibold text-teal-900"
                        : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(p.id)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelect(p.id)}
                      />
                      <span className="truncate">{p.name}</span>
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                      {p.transactionCount}
                    </span>
                  </div>
                ))}

                <div className="mt-3 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Transfer Payees ({transferPayees.length})
                </div>
                {transferPayees.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => setActiveId(p.id)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 ${
                      activeId === p.id
                        ? "bg-teal-50 font-semibold text-teal-900"
                        : "text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <span className="truncate">{p.name}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                      {p.transactionCount}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Right Detail Panel */}
            <div className="flex-1 overflow-y-auto p-6">
              {!activePayee ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-400">
                  Select a payee to rename, configure auto-categorization, or
                  add import renaming rules. Check 2+ payees to combine them.
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1">
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Payee Name
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          disabled={activePayee.isTransferPayee}
                          value={nameDraft}
                          onChange={(e) => setNameDraft(e.target.value)}
                          onBlur={handleRename}
                          className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-60"
                        />
                        {!activePayee.isTransferPayee && (
                          <button
                            type="button"
                            onClick={handleRename}
                            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                          >
                            Save Name
                          </button>
                        )}
                      </div>
                    </div>

                    {!activePayee.isTransferPayee && (
                      <button
                        type="button"
                        onClick={() => handleDelete(activePayee)}
                        className="mt-5 inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                  </div>

                  {/* Show N Transactions (FR-106) */}
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                    <span className="text-slate-600">
                      Used in{" "}
                      <strong className="tabular-nums text-slate-900">
                        {activePayee.transactionCount}
                      </strong>{" "}
                      transaction
                      {activePayee.transactionCount === 1 ? "" : "s"}
                    </span>
                    <button
                      type="button"
                      disabled={activePayee.transactionCount === 0}
                      onClick={() => handleShowTransactions(activePayee)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 font-semibold text-teal-700 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Show {activePayee.transactionCount} Transaction
                      {activePayee.transactionCount === 1 ? "" : "s"}
                    </button>
                  </div>

                  {!activePayee.isTransferPayee && (
                    <>
                      {/* Auto-Categorization 3-Mode Control (FR-105) */}
                      <div className="rounded-xl border border-slate-200 p-4">
                        <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                          Auto-Categorize Payee
                        </div>
                        <div className="space-y-2 text-xs">
                          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 p-2.5 hover:bg-slate-50">
                            <input
                              type="radio"
                              name="auto-cat-mode"
                              className="mt-0.5"
                              checked={activeMode === "history"}
                              onChange={() =>
                                handleUpdateField(
                                  activePayee,
                                  { autoCategorizeMode: "history" },
                                  "Set auto-categorize to history",
                                )
                              }
                            />
                            <div>
                              <div className="font-semibold text-slate-900">
                                Automatically from History
                              </div>
                              <div className="mt-0.5 text-slate-500">
                                Current default category:{" "}
                                <span className="font-semibold text-teal-700">
                                  {activePayee.inferredCategoryName ??
                                    "None yet (learns from your last 3 transactions)"}
                                </span>
                              </div>
                            </div>
                          </label>

                          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 p-2.5 hover:bg-slate-50">
                            <input
                              type="radio"
                              name="auto-cat-mode"
                              className="mt-0.5"
                              checked={activeMode === "fixed"}
                              onChange={() =>
                                handleUpdateField(
                                  activePayee,
                                  {
                                    autoCategorizeMode: "fixed",
                                    autoCategoryId:
                                      activePayee.autoCategoryId ??
                                      activePayee.inferredCategoryId ??
                                      null,
                                  },
                                  "Set auto-categorize to fixed category",
                                )
                              }
                            />
                            <div className="flex-1">
                              <div className="font-semibold text-slate-900">
                                Always Use Specific Category
                              </div>
                              {activeMode === "fixed" && (
                                <select
                                  value={activePayee.autoCategoryId ?? ""}
                                  onChange={(e) =>
                                    handleUpdateField(
                                      activePayee,
                                      {
                                        autoCategorizeMode: "fixed",
                                        autoCategoryId: e.target.value || null,
                                      },
                                      "Update fixed auto-category",
                                    )
                                  }
                                  className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                >
                                  <option value="">Select a category...</option>
                                  {categories.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.isRta
                                        ? c.name
                                        : `${c.groupName}: ${c.name}`}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          </label>

                          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 p-2.5 hover:bg-slate-50">
                            <input
                              type="radio"
                              name="auto-cat-mode"
                              className="mt-0.5"
                              checked={activeMode === "disabled"}
                              onChange={() =>
                                handleUpdateField(
                                  activePayee,
                                  { autoCategorizeMode: "disabled" },
                                  "Turn off auto-categorization",
                                )
                              }
                            />
                            <div>
                              <div className="font-semibold text-slate-900">
                                Off
                              </div>
                              <div className="text-slate-500">
                                Never pre-fill a category when choosing or
                                importing this payee.
                              </div>
                            </div>
                          </label>
                        </div>
                      </div>

                      {/* Visibility Toggle (FR-077) */}
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={activePayee.includeInList}
                          onChange={(e) =>
                            handleUpdateField(
                              activePayee,
                              { includeInList: e.target.checked },
                              e.target.checked
                                ? "Show payee in autocomplete list"
                                : "Hide payee from autocomplete list",
                            )
                          }
                        />
                        Include in Payee List autocomplete
                      </label>

                      {/* Renaming Rules (FR-078) */}
                      <div className="rounded-xl border border-slate-200 p-4">
                        <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                          Import Renaming Rules
                        </h4>
                        <p className="mb-3 text-xs text-slate-500">
                          When an imported bank statement payee matches any rule
                          below, normalize it to{" "}
                          <strong>{activePayee.name}</strong>.
                        </p>

                        {activePayee.rules.length > 0 && (
                          <div className="mb-3 space-y-1.5">
                            {activePayee.rules.map((r) => (
                              <div
                                key={r.id}
                                className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs"
                              >
                                <span>
                                  <span className="font-semibold text-teal-700">
                                    {r.matchType.replace("_", " ")}
                                  </span>{" "}
                                  &ldquo;{r.matchValue}&rdquo;
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDeleteRule(activePayee.id, r)
                                  }
                                  className="text-slate-400 hover:text-red-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        <form onSubmit={handleAddRule} className="flex gap-2">
                          <select
                            value={newRuleType}
                            onChange={(e) =>
                              setNewRuleType(
                                e.target.value as
                                  | "equals"
                                  | "contains"
                                  | "starts_with"
                                  | "ends_with",
                              )
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="contains">Contains</option>
                            <option value="equals">Equals</option>
                            <option value="starts_with">Starts With</option>
                            <option value="ends_with">Ends With</option>
                          </select>
                          <input
                            type="text"
                            value={newRuleValue}
                            onChange={(e) => setNewRuleValue(e.target.value)}
                            placeholder="e.g. TRADER JOES"
                            className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add Rule
                          </button>
                        </form>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-200 px-6 py-3">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Done
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
