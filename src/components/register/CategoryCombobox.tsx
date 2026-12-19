"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowLeftRight,
  ChevronDown,
  Plus,
  Search,
  Split,
  X,
} from "lucide-react";
import type {
  CategoryOptionDTO,
  PayeeOptionDTO,
  PlanDTO,
} from "@/lib/types";
import { formatCategoryLabel, formatMoney } from "@/domain/formatting";
import { apiFetch, ApiError } from "@/lib/client-api";

type FlatOption =
  | { kind: "clear"; key: string; label: string }
  | { kind: "split"; key: string; label: string }
  | { kind: "rta_custom"; key: string; value: string; label: string; availableMilliunits?: string }
  | { kind: "transfer"; key: string; payee: PayeeOptionDTO }
  | { kind: "category"; key: string; cat: CategoryOptionDTO };

export function CategoryCombobox({
  plan,
  categories,
  value,
  onChange,
  allowSplit = false,
  allowClear = true,
  includeCreditCardPayments = false,
  rtaOption,
  transferPayees,
  selectedTransferLabel,
  onSelectTransfer,
  onCategoryCreated,
  placeholder = "Select category...",
  ariaLabel = "Category",
  compact = false,
}: {
  plan: PlanDTO;
  categories: CategoryOptionDTO[];
  value: string; // categoryId | "__split__" | "transfer:<payeeId>" | "" | rtaOption.value
  onChange: (nextVal: string) => void;
  allowSplit?: boolean;
  allowClear?: boolean;
  includeCreditCardPayments?: boolean;
  rtaOption?: { value: string; label: string; availableMilliunits?: string };
  transferPayees?: PayeeOptionDTO[];
  selectedTransferLabel?: string;
  onSelectTransfer?: (payee: PayeeOptionDTO) => void;
  onCategoryCreated?: (created: { id: string; groupId: string; name: string }) => void | Promise<void>;
  placeholder?: string;
  ariaLabel?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);

  // Inline "+ New Category" state
  const [creating, setCreating] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatGroupId, setNewCatGroupId] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-option-idx="${highlightIdx}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [open, highlightIdx]);

  const userGroups = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      if (c.isRta || c.isCreditCardPayment) continue;
      if (!map.has(c.groupId)) map.set(c.groupId, c.groupName || "Categories");
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [categories]);

  const lower = query.trim().toLowerCase();

  const { showCustomRta, rtaCats, groupedCats, filteredTransfers, flatOptions } = useMemo(() => {
    const customRtaMatches = Boolean(
      rtaOption &&
        (!lower ||
          rtaOption.label.toLowerCase().includes(lower) ||
          "ready to assign".includes(lower) ||
          "rta".includes(lower)),
    );
    const rta = categories.filter(
      (c) =>
        c.isRta &&
        (!lower ||
          c.name.toLowerCase().includes(lower) ||
          "inflow".includes(lower) ||
          "ready to assign".includes(lower)),
    );
    const byGroup = new Map<string, CategoryOptionDTO[]>();
    for (const c of categories) {
      if (c.isRta) continue;
      if (c.isCreditCardPayment && !includeCreditCardPayments) continue;
      if (
        lower &&
        !c.name.toLowerCase().includes(lower) &&
        !c.groupName.toLowerCase().includes(lower)
      ) {
        continue;
      }
      const arr = byGroup.get(c.groupName) ?? [];
      arr.push(c);
      byGroup.set(c.groupName, arr);
    }

    const transfers = (transferPayees ?? []).filter(
      (p) => !lower || p.name.toLowerCase().includes(lower) || "transfer".includes(lower) || "payment".includes(lower),
    );

    const flat: FlatOption[] = [];
    if (allowClear && !lower) {
      flat.push({ kind: "clear", key: "__clear__", label: "Uncategorized" });
    }
    if (allowSplit && (!lower || "split".includes(lower))) {
      flat.push({ kind: "split", key: "__split__", label: "Split (Multiple Categories)" });
    }
    if (customRtaMatches && rtaOption) {
      flat.push({
        kind: "rta_custom",
        key: rtaOption.value,
        value: rtaOption.value,
        label: rtaOption.label,
        availableMilliunits: rtaOption.availableMilliunits,
      });
    }
    for (const c of rta) {
      flat.push({ kind: "category", key: c.id, cat: c });
    }
    for (const tp of transfers) {
      flat.push({ kind: "transfer", key: `transfer:${tp.id}`, payee: tp });
    }
    for (const [, cats] of byGroup) {
      for (const c of cats) {
        flat.push({ kind: "category", key: c.id, cat: c });
      }
    }

    return {
      showCustomRta: customRtaMatches,
      rtaCats: rta,
      groupedCats: Array.from(byGroup.entries()),
      filteredTransfers: transfers,
      flatOptions: flat,
    };
  }, [categories, lower, allowClear, allowSplit, includeCreditCardPayments, rtaOption, transferPayees]);

  const selectedLabel = useMemo(() => {
    if (rtaOption && value === rtaOption.value) return rtaOption.label;
    if (value === "__split__") return "Split (Multiple Categories)";
    if (value.startsWith("transfer:")) {
      const pid = value.slice(9);
      return (
        transferPayees?.find((p) => p.id === pid)?.name ??
        selectedTransferLabel ??
        "Transfer"
      );
    }
    const found = categories.find((c) => c.id === value);
    return found
      ? formatCategoryLabel(found.groupName, found.name, found.isRta)
      : "";
  }, [value, categories, transferPayees, selectedTransferLabel, rtaOption]);

  const selectedCat = useMemo(
    () => categories.find((c) => c.id === value) ?? null,
    [categories, value],
  );

  const selectOption = (opt: FlatOption) => {
    if (opt.kind === "clear") {
      onChange("");
    } else if (opt.kind === "split") {
      onChange("__split__");
    } else if (opt.kind === "rta_custom") {
      onChange(opt.value);
    } else if (opt.kind === "transfer") {
      if (onSelectTransfer) {
        onSelectTransfer(opt.payee);
      } else {
        onChange(`transfer:${opt.payee.id}`);
      }
    } else {
      onChange(opt.cat.id);
    }
    setOpen(false);
    setQuery("");
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    const targetGroupId = newCatGroupId || userGroups[0]?.id;
    if (!trimmed || !targetGroupId) return;
    setCreateBusy(true);
    setCreateError(null);
    try {
      const res = await apiFetch<{
        category: { id: string; groupId: string; name: string };
      }>(`/api/plans/${plan.id}/categories`, {
        method: "POST",
        body: JSON.stringify({ groupId: targetGroupId, name: trimmed }),
      });
      await onCategoryCreated?.(res.category);
      onChange(res.category.id);
      setCreating(false);
      setNewCatName("");
      setQuery("");
      setOpen(false);
    } catch (err) {
      setCreateError(
        err instanceof ApiError ? err.message : "Could not create category",
      );
    } finally {
      setCreateBusy(false);
    }
  };

  const renderBalancePill = (cat: CategoryOptionDTO) => {
    if (cat.isRta || cat.availableMilliunits === undefined) return null;
    const avail = BigInt(cat.availableMilliunits);
    const cashOver = BigInt(cat.cashOverspentMilliunits ?? "0");
    const creditOver = BigInt(cat.creditOverspentMilliunits ?? "0");
    const badgeCls =
      cashOver < 0n || (avail < 0n && creditOver === 0n)
        ? "bg-rose-100 text-rose-700"
        : creditOver < 0n
          ? "bg-amber-100 text-amber-800"
          : avail > 0n
            ? "bg-emerald-100 text-emerald-800"
            : "bg-slate-100 text-slate-500";
    return (
      <span
        data-money="true"
        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${badgeCls}`}
      >
        {formatMoney(avail, plan)}
      </span>
    );
  };

  let optionCursor = 0;

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setHighlightIdx(0);
          setCreating(false);
          setCreateError(null);
          setTimeout(() => searchRef.current?.focus(), 0);
        } else {
          setQuery("");
          setCreating(false);
        }
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          className={`flex w-full items-center justify-between gap-1.5 rounded-md border border-slate-300 bg-white text-left text-xs transition hover:border-slate-400 focus:border-teal-600 focus:outline-none ${
            compact ? "px-2 py-1" : "px-2 py-1.5"
          }`}
        >
          <span
            className={`truncate ${
              selectedLabel ? "font-medium text-slate-900" : "text-slate-400"
            }`}
          >
            {selectedLabel || placeholder}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {selectedCat && renderBalancePill(selectedCat)}
            {!selectedCat &&
              rtaOption &&
              value === rtaOption.value &&
              rtaOption.availableMilliunits !== undefined && (
                <span
                  data-money="true"
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    BigInt(rtaOption.availableMilliunits) < 0n
                      ? "bg-rose-100 text-rose-700"
                      : BigInt(rtaOption.availableMilliunits) > 0n
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {formatMoney(BigInt(rtaOption.availableMilliunits), plan)}
                </span>
              )}
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </span>
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          sideOffset={4}
          align="start"
          className="z-[60] w-80 max-w-[92vw] rounded-xl border border-slate-200 bg-white shadow-xl"
        >
          {/* Search input */}
          <div className="flex items-center gap-1.5 border-b border-slate-100 px-2.5 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightIdx(0);
              }}
              onKeyDown={(e) => {
                if (creating) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlightIdx((i) =>
                    flatOptions.length === 0 ? 0 : (i + 1) % flatOptions.length,
                  );
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlightIdx((i) =>
                    flatOptions.length === 0
                      ? 0
                      : (i - 1 + flatOptions.length) % flatOptions.length,
                  );
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  const opt = flatOptions[highlightIdx];
                  if (opt) selectOption(opt);
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
              placeholder="Search categories..."
              className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {creating ? (
            <form onSubmit={handleCreateCategory} className="space-y-2.5 p-3 text-xs">
              <div className="font-semibold text-slate-800">New Category</div>
              {createError && (
                <div className="rounded bg-rose-50 px-2 py-1 text-rose-700">
                  {createError}
                </div>
              )}
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">
                  Category Group
                </label>
                <select
                  value={newCatGroupId || userGroups[0]?.id || ""}
                  onChange={(e) => setNewCatGroupId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                >
                  {userGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">
                  Category Name
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="e.g. Coffee Shops"
                  className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="rounded-md border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createBusy || !newCatName.trim()}
                  className="rounded-md bg-teal-600 px-3 py-1 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {createBusy ? "Adding..." : "Create"}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div ref={listRef} className="max-h-64 overflow-y-auto p-1.5 text-xs">
                {allowClear && !lower && (() => {
                  const idx = optionCursor++;
                  return (
                    <button
                      key="__clear__"
                      type="button"
                      data-option-idx={idx}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => selectOption(flatOptions[idx]!)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 italic text-slate-500 ${
                        highlightIdx === idx ? "bg-teal-50 text-teal-900" : "hover:bg-slate-50"
                      }`}
                    >
                      Uncategorized (Clear)
                    </button>
                  );
                })()}

                {allowSplit && (!lower || "split".includes(lower)) && (() => {
                  const idx = optionCursor++;
                  return (
                    <button
                      key="__split__"
                      type="button"
                      data-option-idx={idx}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => selectOption(flatOptions[idx]!)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-semibold text-teal-700 ${
                        highlightIdx === idx ? "bg-teal-50" : "hover:bg-slate-50"
                      }`}
                    >
                      <Split className="h-3.5 w-3.5" />
                      Split (Multiple Categories)
                    </button>
                  );
                })()}

                {showCustomRta && rtaOption && (() => {
                  const idx = optionCursor++;
                  const isSel = value === rtaOption.value;
                  const avail =
                    rtaOption.availableMilliunits !== undefined
                      ? BigInt(rtaOption.availableMilliunits)
                      : null;
                  return (
                    <button
                      key={rtaOption.value}
                      type="button"
                      data-option-idx={idx}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => selectOption(flatOptions[idx]!)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 font-semibold text-emerald-700 ${
                        highlightIdx === idx
                          ? "bg-teal-50"
                          : isSel
                            ? "bg-slate-100"
                            : "hover:bg-slate-50"
                      }`}
                    >
                      <span className="truncate">{rtaOption.label}</span>
                      {avail !== null && (
                        <span
                          data-money="true"
                          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                            avail < 0n
                              ? "bg-rose-100 text-rose-700"
                              : avail > 0n
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {formatMoney(avail, plan)}
                        </span>
                      )}
                    </button>
                  );
                })()}

                {rtaCats.map((c) => {
                  const idx = optionCursor++;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-option-idx={idx}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => selectOption(flatOptions[idx]!)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 font-semibold text-emerald-700 ${
                        highlightIdx === idx ? "bg-teal-50" : "hover:bg-slate-50"
                      }`}
                    >
                      <span className="truncate">{c.name}</span>
                    </button>
                  );
                })}

                {filteredTransfers.length > 0 && (
                  <div className="mt-1">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Payments &amp; Transfers
                    </div>
                    {filteredTransfers.map((tp) => {
                      const idx = optionCursor++;
                      return (
                        <button
                          key={`transfer:${tp.id}`}
                          type="button"
                          data-option-idx={idx}
                          onMouseEnter={() => setHighlightIdx(idx)}
                          onClick={() => selectOption(flatOptions[idx]!)}
                          className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-slate-700 ${
                            highlightIdx === idx ? "bg-teal-50 text-teal-900" : "hover:bg-slate-50"
                          }`}
                        >
                          <ArrowLeftRight className="h-3 w-3 shrink-0 text-teal-600" />
                          <span className="truncate">{tp.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {groupedCats.map(([groupName, cats]) => (
                  <div key={groupName} className="mt-1">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {groupName}
                    </div>
                    {cats.map((c) => {
                      const idx = optionCursor++;
                      const isSel = value === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          data-option-idx={idx}
                          onMouseEnter={() => setHighlightIdx(idx)}
                          onClick={() => selectOption(flatOptions[idx]!)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 ${
                            highlightIdx === idx
                              ? "bg-teal-50 text-teal-900"
                              : isSel
                                ? "bg-slate-100 font-semibold text-slate-900"
                                : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="truncate">
                            {c.name}
                            {c.groupName ? (
                              <span className="ml-1 font-normal text-slate-400">
                                ({c.groupName})
                              </span>
                            ) : null}
                          </span>
                          {renderBalancePill(c)}
                        </button>
                      );
                    })}
                  </div>
                ))}

                {flatOptions.length === 0 && (
                  <div className="px-3 py-4 text-center text-slate-400">
                    No matching categories
                  </div>
                )}
              </div>

              {onCategoryCreated && userGroups.length > 0 && (
                <div className="border-t border-slate-100 p-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setNewCatName(query.trim());
                      setNewCatGroupId(userGroups[0]?.id ?? "");
                      setCreating(true);
                    }}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {query.trim()
                      ? `New Category "${query.trim()}"`
                      : "New Category"}
                  </button>
                </div>
              )}
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
