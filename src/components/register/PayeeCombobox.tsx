"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { ArrowLeftRight, ChevronDown, Plus, User, X } from "lucide-react";
import type { PayeeOptionDTO } from "@/lib/types";

type FlatPayeeItem =
  | { kind: "create"; name: string }
  | { kind: "payee"; payee: PayeeOptionDTO };

export function PayeeCombobox({
  payees,
  currentAccountId,
  closedAccountIds,
  valueText,
  onSelect,
  placeholder = "Payee or Transfer : Account",
  ariaLabel = "Payee",
}: {
  payees: PayeeOptionDTO[];
  currentAccountId?: string;
  closedAccountIds?: ReadonlySet<string>;
  valueText: string;
  onSelect: (selection: {
    payeeId: string | null;
    payeeName: string;
    payee: PayeeOptionDTO | null;
  }) => void;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const lower = valueText.trim().toLowerCase();

  const isExcludedTransfer = useCallback(
    (p: PayeeOptionDTO) =>
      Boolean(
        (currentAccountId && p.transferAccountId === currentAccountId) ||
          (p.isTransferPayee &&
            p.transferAccountId &&
            closedAccountIds?.has(p.transferAccountId)),
      ),
    [currentAccountId, closedAccountIds],
  );

  const { transfers, saved, flat } = useMemo(() => {
    const eligible = payees.filter((p) => !isExcludedTransfer(p));
    const matching = lower
      ? eligible.filter((p) => p.name.toLowerCase().includes(lower))
      : eligible;
    const txTransfers = matching.filter((p) => p.isTransferPayee);
    const txSaved = matching.filter((p) => !p.isTransferPayee);
    const exactMatch = eligible.some((p) => p.name.toLowerCase() === lower);

    const list: FlatPayeeItem[] = [];
    if (valueText.trim() && !exactMatch) {
      list.push({ kind: "create", name: valueText.trim() });
    }
    for (const p of txTransfers) list.push({ kind: "payee", payee: p });
    for (const p of txSaved) list.push({ kind: "payee", payee: p });

    return { transfers: txTransfers, saved: txSaved, flat: list };
  }, [payees, isExcludedTransfer, lower, valueText]);

  const chooseItem = (item: FlatPayeeItem) => {
    if (item.kind === "create") {
      onSelect({ payeeId: null, payeeName: item.name, payee: null });
    } else {
      onSelect({
        payeeId: item.payee.id,
        payeeName: item.payee.name,
        payee: item.payee,
      });
    }
    setOpen(false);
  };

  let cursor = 0;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <div className="relative flex items-center">
          <input
            ref={inputRef}
            type="text"
            aria-label={ariaLabel}
            value={valueText}
            onFocus={() => {
              setHighlightIdx(0);
              setOpen(true);
            }}
            onChange={(e) => {
              const val = e.target.value;
              const exact =
                payees.find(
                  (p) =>
                    p.name.toLowerCase() === val.trim().toLowerCase() &&
                    !isExcludedTransfer(p),
                ) ?? null;
              onSelect({
                payeeId: exact?.id ?? null,
                payeeName: val,
                payee: exact,
              });
              setHighlightIdx(0);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setHighlightIdx((i) =>
                  flat.length === 0 ? 0 : (i + 1) % flat.length,
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setOpen(true);
                setHighlightIdx((i) =>
                  flat.length === 0 ? 0 : (i - 1 + flat.length) % flat.length,
                );
              } else if (e.key === "Enter" && open && flat[highlightIdx]) {
                e.preventDefault();
                e.stopPropagation();
                chooseItem(flat[highlightIdx]!);
              } else if (e.key === "Tab") {
                setOpen(false);
              } else if (e.key === "Escape") {
                e.stopPropagation();
                setOpen(false);
              }
            }}
            placeholder={placeholder}
            className="w-full rounded-md border border-slate-300 bg-white py-1.5 pr-7 pl-2 text-xs focus:border-teal-600 focus:outline-none"
          />
          {valueText ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Clear payee"
              onClick={() => {
                onSelect({ payeeId: null, payeeName: "", payee: null });
                inputRef.current?.focus();
              }}
              className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3 w-3" />
            </button>
          ) : (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Toggle payee list"
              onClick={() => {
                setOpen((v) => !v);
                inputRef.current?.focus();
              }}
              className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:text-slate-600"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </Popover.Anchor>

      <Popover.Portal>
        <Popover.Content
          sideOffset={4}
          align="start"
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="z-[60] max-h-64 w-72 max-w-[92vw] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 text-xs shadow-xl"
        >
          {flat.length === 0 ? (
            <div className="px-3 py-3 text-center text-slate-400">
              Type a payee name to create one
            </div>
          ) : (
            <>
              {flat[0]?.kind === "create" && (() => {
                const idx = cursor++;
                const item = flat[0]!;
                return (
                  <button
                    key="__create__"
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      chooseItem(item);
                    }}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    className={`mb-1 flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold text-teal-700 ${
                      highlightIdx === idx ? "bg-teal-50" : "hover:bg-slate-50"
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      Create &ldquo;{item.name}&rdquo;
                    </span>
                  </button>
                );
              })()}

              {transfers.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Payments &amp; Transfers
                  </div>
                  {transfers.map((p) => {
                    const idx = cursor++;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          chooseItem({ kind: "payee", payee: p });
                        }}
                        onMouseEnter={() => setHighlightIdx(idx)}
                        className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left ${
                          highlightIdx === idx
                            ? "bg-teal-50 font-semibold text-teal-900"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <ArrowLeftRight className="h-3 w-3 shrink-0 text-teal-600" />
                        <span className="truncate">{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {saved.length > 0 && (
                <div className={transfers.length > 0 ? "mt-1" : ""}>
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Saved Payees
                  </div>
                  {saved.map((p) => {
                    const idx = cursor++;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          chooseItem({ kind: "payee", payee: p });
                        }}
                        onMouseEnter={() => setHighlightIdx(idx)}
                        className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left ${
                          highlightIdx === idx
                            ? "bg-teal-50 font-semibold text-teal-900"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <User className="h-3 w-3 shrink-0 text-slate-400" />
                        <span className="truncate">{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
