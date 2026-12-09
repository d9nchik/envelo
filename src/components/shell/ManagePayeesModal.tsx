"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { GitMerge, Plus, Search, Trash2, X } from "lucide-react";
import type { CategoryOptionDTO, PayeeDetailDTO, PlanDTO } from "@/lib/types";
import { apiFetch, ApiError } from "@/lib/client-api";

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

  const handleRename = async () => {
    if (!activePayee || !nameDraft.trim() || nameDraft.trim() === activePayee.name) {
      return;
    }
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/payees/${activePayee.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: nameDraft.trim() }),
      });
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Rename failed");
    }
  };

  const handleUpdateField = async (
    payeeId: string,
    patch: { autoCategoryId?: string | null; includeInList?: boolean },
  ) => {
    setError(null);
    await apiFetch(`/api/plans/${plan.id}/payees/${payeeId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    await load();
    onChanged();
  };

  const handleDelete = async (payee: PayeeDetailDTO) => {
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/payees/${payee.id}`, {
        method: "DELETE",
      });
      if (activeId === payee.id) setActiveId(null);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Delete failed");
    }
  };

  const handleCombine = async () => {
    if (selectedIds.length < 2) return;
    const targetId = selectedIds[0]!;
    const targetPayee = payees.find((p) => p.id === targetId);
    const mergedName = window.prompt(
      `Combine ${selectedIds.length} payees into:`,
      targetPayee?.name ?? "",
    );
    if (!mergedName || !mergedName.trim()) return;
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/payees`, {
        method: "POST",
        body: JSON.stringify({
          action: "merge",
          targetPayeeId: targetId,
          sourcePayeeIds: selectedIds.slice(1),
          newName: mergedName.trim(),
        }),
      });
      setSelectedIds([]);
      setActiveId(targetId);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Merge failed");
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePayee || !newRuleValue.trim()) return;
    setError(null);
    await apiFetch(`/api/plans/${plan.id}/payees/${activePayee.id}/rules`, {
      method: "POST",
      body: JSON.stringify({
        matchType: newRuleType,
        matchValue: newRuleValue.trim(),
      }),
    });
    setNewRuleValue("");
    await load();
  };

  const handleDeleteRule = async (payeeId: string, ruleId: string) => {
    await apiFetch(
      `/api/plans/${plan.id}/payees/${payeeId}/rules?ruleId=${ruleId}`,
      { method: "DELETE" },
    );
    await load();
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex h-[80vh] w-full max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <Dialog.Title className="text-lg font-semibold text-slate-900">
              Manage Payees
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </Dialog.Close>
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
                  <div className="flex items-start justify-between gap-4">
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

                    {!activePayee.isTransferPayee &&
                      activePayee.transactionCount === 0 && (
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

                  {!activePayee.isTransferPayee && (
                    <>
                      {/* Auto-Categorize (FR-076) */}
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          Auto-Categorize Default Category
                        </label>
                        <select
                          value={activePayee.autoCategoryId ?? ""}
                          onChange={(e) =>
                            handleUpdateField(activePayee.id, {
                              autoCategoryId: e.target.value || null,
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="">None</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.isRta ? c.name : `${c.groupName}: ${c.name}`}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Visibility Toggle (FR-077) */}
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={activePayee.includeInList}
                          onChange={(e) =>
                            handleUpdateField(activePayee.id, {
                              includeInList: e.target.checked,
                            })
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
                                    handleDeleteRule(activePayee.id, r.id)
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
