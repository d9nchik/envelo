"use client";

import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Check,
  Flag,
  Link2,
  Lock,
  Paperclip,
  Trash2,
} from "lucide-react";
import {
  FLAG_COLORS,
  type CategoryOptionDTO,
  type FlagColor,
  type PayeeOptionDTO,
  type PlanDTO,
  type SidebarAccountDTO,
  type TransactionRowDTO,
} from "@/lib/types";
import { formatDate, formatMoney } from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { isSystemCreditBalanceRow } from "@/domain/register-search";
import { FLAG_COLOR_STYLES } from "@/components/shell/EditFlagsModal";
import {
  TransactionFormRow,
  type TransactionDraftPayload,
} from "./TransactionFormRow";
import { PerfProfiler } from "@/lib/perf/PerfProfiler";

export interface DesktopRegisterTableHandle {
  scrollToIndex: (index: number) => void;
}

const DesktopRegisterRow = React.memo(function DesktopRegisterRow({
  tx,
  rowIndex,
  plan,
  flagLabels,
  gridTemplateColumns,
  showFlags,
  isAllAccounts,
  showRunningBalance,
  showImages,
  accountOnBudgetById,
  isSelected,
  isFocused,
  isFlagMenuOpen,
  onOpenFlagMenu,
  onCloseFlagMenu,
  onSetFlag,
  onRowClick,
  onCheckRow,
  onApproveTx,
  onOpenAttachments,
  onToggleCleared,
  onDeleteTx,
}: {
  tx: TransactionRowDTO;
  rowIndex: number;
  plan: PlanDTO;
  flagLabels: Record<FlagColor, string>;
  gridTemplateColumns: string;
  showFlags: boolean;
  isAllAccounts: boolean;
  showRunningBalance: boolean;
  showImages: boolean;
  accountOnBudgetById: Map<string, boolean>;
  isSelected: boolean;
  isFocused: boolean;
  isFlagMenuOpen: boolean;
  onOpenFlagMenu: (txId: string) => void;
  onCloseFlagMenu: () => void;
  onSetFlag: (txId: string, color: FlagColor | null) => void;
  onRowClick: (rowIndex: number, txId: string, e: React.MouseEvent) => void;
  onCheckRow: (rowIndex: number, txId: string, shiftKey: boolean) => void;
  onApproveTx: (txId: string) => void;
  onOpenAttachments: (txId: string) => void;
  onToggleCleared: (tx: TransactionRowDTO) => void;
  onDeleteTx: (tx: TransactionRowDTO) => void;
}) {
  const amt = BigInt(tx.amountMilliunits);
  const outflowAmt = amt < 0n ? absBigInt(amt) : null;
  const inflowAmt = amt > 0n ? amt : null;

  return (
    <div
      className={`border-b border-slate-100 ${
        isSelected
          ? "bg-teal-50/70"
          : !tx.approved
            ? "bg-blue-50/30 hover:bg-blue-50/60"
            : "hover:bg-slate-50/90"
      } ${isFocused ? "ring-1 ring-inset ring-teal-400" : ""}`}
    >
      <div
        style={{ gridTemplateColumns }}
        onClick={(e) => onRowClick(rowIndex, tx.id, e)}
        className="group grid cursor-pointer items-center px-4 py-2.5 text-xs"
      >
        <div onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={isSelected}
            onClick={(e) => {
              e.stopPropagation();
              onCheckRow(rowIndex, tx.id, e.shiftKey);
            }}
            onChange={() => {}}
            className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
          />
        </div>

        {showFlags && (
          <div
            className="flex justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            {isFlagMenuOpen ? (
              <DropdownMenu.Root
                open={true}
                onOpenChange={(open) => {
                  if (!open) onCloseFlagMenu();
                }}
              >
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    title={
                      tx.flagColor ? flagLabels[tx.flagColor] : "Set flag"
                    }
                    className="rounded p-1 hover:bg-slate-100"
                  >
                    <Flag
                      className={`h-3.5 w-3.5 ${
                        tx.flagColor
                          ? `${FLAG_COLOR_STYLES[tx.flagColor].text} fill-current`
                          : "text-slate-400"
                      }`}
                    />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    sideOffset={4}
                    align="start"
                    className="z-50 w-40 rounded-xl border border-slate-200 bg-white p-1 text-xs shadow-xl"
                  >
                    <DropdownMenu.Item
                      onSelect={() => {
                        onCloseFlagMenu();
                        onSetFlag(tx.id, null);
                      }}
                      className="cursor-pointer rounded-lg px-2.5 py-1.5 text-slate-600 outline-none hover:bg-slate-100"
                    >
                      No Flag
                    </DropdownMenu.Item>
                    {FLAG_COLORS.map((color) => (
                      <DropdownMenu.Item
                        key={color}
                        onSelect={() => {
                          onCloseFlagMenu();
                          onSetFlag(tx.id, color);
                        }}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
                      >
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${FLAG_COLOR_STYLES[color].dot}`}
                        />
                        {flagLabels[color]}
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            ) : (
              <button
                type="button"
                onClick={() => onOpenFlagMenu(tx.id)}
                title={tx.flagColor ? flagLabels[tx.flagColor] : "Set flag"}
                className="rounded p-1 hover:bg-slate-100"
              >
                <Flag
                  className={`h-3.5 w-3.5 ${
                    tx.flagColor
                      ? `${FLAG_COLOR_STYLES[tx.flagColor].text} fill-current`
                      : "text-slate-300 opacity-0 group-hover:opacity-100"
                  }`}
                />
              </button>
            )}
          </div>
        )}

        {isAllAccounts && (
          <div className="truncate pr-2 font-medium text-slate-700">
            {tx.accountName}
          </div>
        )}
        <div className="tabular-nums text-slate-600">
          {formatDate(tx.date, plan.dateFormat)}
        </div>
        <div className="flex min-w-0 items-center gap-1.5 pr-2">
          {!tx.approved && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onApproveTx(tx.id);
              }}
              title="Click to Approve"
              className="shrink-0 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-blue-700"
            >
              Approve
            </button>
          )}
          {tx.matchedTransactionId && (
            <span title="Matched imported transaction">
              <Link2 className="h-3.5 w-3.5 shrink-0 text-blue-600" />
            </span>
          )}
          <span className="truncate font-medium text-slate-900">
            {tx.payeeName || (
              <span className="italic text-slate-400">No payee</span>
            )}
          </span>
        </div>
        <div className="truncate pr-2 text-slate-700">
          {tx.categoryName ? (
            tx.categoryName
          ) : (() => {
            const isBothOnBudgetTransfer = Boolean(
              tx.isTransfer &&
                tx.accountOnBudget &&
                tx.transferAccountId &&
                accountOnBudgetById.get(tx.transferAccountId),
            );
            const isCreditSystem = isSystemCreditBalanceRow(
              tx.accountGroup,
              tx.payeeName,
            );
            const notNeeded =
              !tx.accountOnBudget || isBothOnBudgetTransfer || isCreditSystem;
            return notNeeded ? (
              <span className="italic text-slate-400">Category not needed</span>
            ) : (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                Needs Category
              </span>
            );
          })()}
        </div>
        <div className="truncate pr-2 text-slate-500">{tx.memo}</div>
        <div
          data-money="true"
          className="text-right font-medium tabular-nums text-slate-900"
        >
          {outflowAmt !== null ? formatMoney(outflowAmt, plan) : ""}
        </div>
        <div
          data-money="true"
          className="text-right font-medium tabular-nums text-emerald-700"
        >
          {inflowAmt !== null ? formatMoney(inflowAmt, plan) : ""}
        </div>
        {!isAllAccounts && showRunningBalance && (
          <div
            data-money="true"
            className={`text-right tabular-nums ${
              BigInt(tx.runningBalance ?? "0") < 0n
                ? "text-rose-600"
                : "text-slate-600"
            }`}
          >
            {formatMoney(BigInt(tx.runningBalance ?? "0"), plan)}
          </div>
        )}
        <div
          className="flex items-center justify-end gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onOpenAttachments(tx.id)}
            title={
              tx.attachments.length > 0
                ? `${tx.attachments.length} receipt(s)`
                : "Attach receipt"
            }
            className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-semibold transition ${
              tx.attachments.length > 0
                ? "bg-teal-50 text-teal-700 hover:bg-teal-100"
                : "text-slate-300 opacity-0 group-hover:opacity-100 hover:bg-slate-100 hover:text-slate-600"
            }`}
          >
            <Paperclip className="h-3.5 w-3.5" />
            {tx.attachments.length > 0 && tx.attachments.length}
          </button>
          <button
            type="button"
            onClick={() => onToggleCleared(tx)}
            title={
              tx.cleared === "reconciled"
                ? "Reconciled (Locked)"
                : tx.cleared === "cleared"
                  ? "Cleared"
                  : "Mark Cleared"
            }
            className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold transition ${
              tx.cleared === "reconciled"
                ? "bg-emerald-700 text-white"
                : tx.cleared === "cleared"
                  ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                  : "border border-slate-300 text-slate-400 hover:border-emerald-500 hover:text-emerald-600"
            }`}
          >
            {tx.cleared === "reconciled" ? (
              <Lock className="h-3 w-3" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onDeleteTx(tx)}
            title="Delete transaction"
            className="rounded p-1 text-slate-300 opacity-0 transition group-hover:opacity-100 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {tx.isSplit && tx.subTransactions.length > 0 && (
        <div className="bg-slate-50/70 pb-1.5">
          {tx.subTransactions.map((s) => {
            const sAmt = BigInt(s.amountMilliunits);
            return (
              <div
                key={s.id}
                style={{ gridTemplateColumns }}
                className="grid items-center px-4 py-1 text-[11px] text-slate-600"
              >
                <div />
                {showFlags && <div />}
                {isAllAccounts && <div />}
                <div />
                <div className="truncate pl-4 text-slate-500">
                  ↳ {s.payeeName ?? "Split"}
                </div>
                <div className="truncate font-medium text-slate-700">
                  {s.categoryName ??
                    (s.transferTransactionId ? "Transfer" : "Uncategorized")}
                </div>
                <div className="truncate text-slate-500">{s.memo}</div>
                <div data-money="true" className="text-right tabular-nums">
                  {sAmt < 0n ? formatMoney(absBigInt(sAmt), plan) : ""}
                </div>
                <div
                  data-money="true"
                  className="text-right tabular-nums text-emerald-700"
                >
                  {sAmt > 0n ? formatMoney(sAmt, plan) : ""}
                </div>
                {!isAllAccounts && showRunningBalance && <div />}
                <div />
              </div>
            );
          })}
        </div>
      )}

      {showImages && tx.attachments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-slate-50/70 px-12 pb-2">
          {tx.attachments.map((att) =>
            att.mimeType.startsWith("image/") ? (
              <button
                key={att.id}
                type="button"
                onClick={() => onOpenAttachments(tx.id)}
                title={att.fileName}
                className="h-12 w-16 overflow-hidden rounded-md border border-slate-200 bg-white shadow-2xs hover:border-teal-500"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={att.url}
                  alt={att.fileName}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              </button>
            ) : (
              <button
                key={att.id}
                type="button"
                onClick={() => onOpenAttachments(tx.id)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-teal-500"
              >
                <Paperclip className="h-3 w-3" />
                {att.fileName}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
});

export interface DesktopRegisterTableProps {
  plan: PlanDTO;
  accounts: SidebarAccountDTO[];
  payees: PayeeOptionDTO[];
  categories: CategoryOptionDTO[];
  flagLabels: Record<FlagColor, string>;
  transactions: TransactionRowDTO[];
  totalCount: number;
  loading: boolean;
  gridTemplateColumns: string;
  showFlags: boolean;
  isAllAccounts: boolean;
  showRunningBalance: boolean;
  showImages: boolean;
  hasActiveFilters: boolean;
  accountOnBudgetById: Map<string, boolean>;
  selectedIdSet: Set<string>;
  focusedIndex: number | null;
  editingTxId: string | null;
  editingSplitMode: boolean;
  onRowClick: (rowIndex: number, txId: string, e: React.MouseEvent) => void;
  onCheckRow: (rowIndex: number, txId: string, shiftKey: boolean) => void;
  onSetFlag: (txId: string, color: FlagColor | null) => void;
  onApproveTx: (txId: string) => void;
  onOpenAttachments: (txId: string) => void;
  onToggleCleared: (tx: TransactionRowDTO) => void;
  onDeleteTx: (tx: TransactionRowDTO) => void;
  onUpdateTx: (txId: string, payload: TransactionDraftPayload) => Promise<void>;
  onCancelEdit: () => void;
  onCategoryCreated: () => Promise<void>;
  onViewAllFilters: () => void;
}

export const DesktopRegisterTable = React.memo(
  forwardRef<DesktopRegisterTableHandle, DesktopRegisterTableProps>(
    function DesktopRegisterTable(
      {
        plan,
        accounts,
        payees,
        categories,
        flagLabels,
        transactions,
        totalCount,
        loading,
        gridTemplateColumns,
        showFlags,
        isAllAccounts,
        showRunningBalance,
        showImages,
        hasActiveFilters,
        accountOnBudgetById,
        selectedIdSet,
        focusedIndex,
        editingTxId,
        editingSplitMode,
        onRowClick,
        onCheckRow,
        onSetFlag,
        onApproveTx,
        onOpenAttachments,
        onToggleCleared,
        onDeleteTx,
        onUpdateTx,
        onCancelEdit,
        onCategoryCreated,
        onViewAllFilters,
      },
      ref,
    ) {
      const scrollContainerRef = useRef<HTMLDivElement>(null);
      const [openFlagMenuTxId, setOpenFlagMenuTxId] = useState<string | null>(
        null,
      );

      const rowVirtualizer = useVirtualizer({
        count: transactions.length,
        getScrollElement: () => scrollContainerRef.current,
        estimateSize: (index) => {
          const tx = transactions[index];
          if (!tx) return 44;
          if (tx.id === editingTxId) return 240;
          let h = 44;
          if (tx.isSplit && tx.subTransactions.length > 0) {
            h += tx.subTransactions.length * 26;
          }
          if (showImages && tx.attachments && tx.attachments.length > 0) {
            h += 68;
          }
          return h;
        },
        overscan: 10,
      });

      useImperativeHandle(
        ref,
        () => ({
          scrollToIndex: (index: number) => {
            rowVirtualizer.scrollToIndex(index, { align: "auto" });
          },
        }),
        [rowVirtualizer],
      );

      const handleCloseFlagMenu = useCallback(() => {
        setOpenFlagMenuTxId(null);
      }, []);

      return (
        <PerfProfiler id="DesktopRegisterTable">
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto pb-20"
          >
            {loading && transactions.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Loading transactions...
              </div>
            ) : transactions.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-500">
                {hasActiveFilters ? (
                  <div className="flex flex-col items-center gap-3">
                    <span>
                      Some transactions are hidden by filters
                      {totalCount > 0 ? ` (${totalCount} total)` : ""}.
                    </span>
                    <button
                      type="button"
                      onClick={onViewAllFilters}
                      className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700"
                    >
                      View All
                    </button>
                  </div>
                ) : (
                  <>
                    No transactions yet. Click <strong>Add Transaction</strong>{" "}
                    or <strong>File Import</strong> to add entries.
                  </>
                )}
              </div>
            ) : (
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: "relative",
                  width: "100%",
                }}
              >
                {rowVirtualizer.getVirtualItems().map((vRow) => {
                  const tx = transactions[vRow.index]!;
                  const isEditing = tx.id === editingTxId;

                  return (
                    <div
                      key={tx.id}
                      data-index={vRow.index}
                      ref={rowVirtualizer.measureElement}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        transform: `translateY(${vRow.start}px)`,
                      }}
                    >
                      {isEditing ? (
                        <TransactionFormRow
                          plan={plan}
                          accounts={accounts}
                          defaultAccountId={tx.accountId}
                          showAccountColumn={isAllAccounts}
                          payees={payees}
                          categories={categories}
                          flagLabels={flagLabels}
                          initialTx={tx}
                          initialSplitMode={editingSplitMode}
                          onCategoryCreated={onCategoryCreated}
                          onSave={(payload) => onUpdateTx(tx.id, payload)}
                          onCancel={onCancelEdit}
                        />
                      ) : (
                        <DesktopRegisterRow
                          tx={tx}
                          rowIndex={vRow.index}
                          plan={plan}
                          flagLabels={flagLabels}
                          gridTemplateColumns={gridTemplateColumns}
                          showFlags={showFlags}
                          isAllAccounts={isAllAccounts}
                          showRunningBalance={showRunningBalance}
                          showImages={showImages}
                          accountOnBudgetById={accountOnBudgetById}
                          isSelected={selectedIdSet.has(tx.id)}
                          isFocused={focusedIndex === vRow.index}
                          isFlagMenuOpen={openFlagMenuTxId === tx.id}
                          onOpenFlagMenu={setOpenFlagMenuTxId}
                          onCloseFlagMenu={handleCloseFlagMenu}
                          onSetFlag={onSetFlag}
                          onRowClick={onRowClick}
                          onCheckRow={onCheckRow}
                          onApproveTx={onApproveTx}
                          onOpenAttachments={onOpenAttachments}
                          onToggleCleared={onToggleCleared}
                          onDeleteTx={onDeleteTx}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* FR-138: "Hidden by Filters" Footer with one-click View All */}
            {transactions.length > 0 &&
              (hasActiveFilters || totalCount > transactions.length) && (
                <div className="flex items-center justify-center gap-3 border-t border-slate-200 bg-slate-50/90 px-4 py-3 text-xs text-slate-600">
                  <span>
                    Some transactions are hidden by filters
                    {totalCount > transactions.length
                      ? ` (${totalCount - transactions.length} hidden)`
                      : ""}
                    .
                  </span>
                  <button
                    type="button"
                    onClick={onViewAllFilters}
                    className="rounded-md border border-teal-300 bg-white px-2.5 py-1 font-semibold text-teal-700 transition hover:bg-teal-50"
                  >
                    View All
                  </button>
                </div>
              )}
          </div>
        </PerfProfiler>
      );
    },
  ),
);
