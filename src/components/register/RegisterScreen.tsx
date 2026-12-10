"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Popover from "@radix-ui/react-popover";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  FileUp,
  Filter,
  Flag,
  Link2,
  Lock,
  Paperclip,
  Pencil,
  Play,
  Plus,
  Redo2,
  Search,
  Star,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  ACCOUNT_TYPE_META,
  FLAG_COLORS,
  type CategoryOptionDTO,
  type PayeeOptionDTO,
  type ScheduledTransactionDTO,
  type TransactionRowDTO,
} from "@/lib/types";
import { usePlan } from "@/components/shell/PlanProvider";
import {
  addMonths,
  currentMonthKey,
  formatDate,
  formatMoney,
  formatRelativeDaysAgo,
  todayIsoDate,
} from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { SCHEDULED_FREQUENCY_LABELS } from "@/domain/scheduled-dates";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  TransactionFormRow,
  type TransactionDraftPayload,
} from "./TransactionFormRow";
import { ReconcileModal } from "./ReconcileModal";
import { FileImportModal } from "./FileImportModal";
import { LoanPayoffView } from "./LoanPayoffView";
import { ReceiptAttachmentsModal } from "./ReceiptAttachmentsModal";
import { FLAG_COLOR_STYLES } from "@/components/shell/EditFlagsModal";

type DatePreset =
  | "all"
  | "this_month"
  | "last_month"
  | "last_3_months"
  | "this_year"
  | "last_year"
  | "custom";

type SortColumn =
  | "account"
  | "date"
  | "payee"
  | "category"
  | "memo"
  | "outflow"
  | "inflow"
  | "cleared";

function computePresetDates(preset: DatePreset): {
  startDate?: string;
  endDate?: string;
} {
  const curMonth = currentMonthKey();
  const year = Number(curMonth.slice(0, 4));
  switch (preset) {
    case "this_month":
      return { startDate: `${curMonth}-01`, endDate: `${curMonth}-31` };
    case "last_month": {
      const lm = addMonths(curMonth, -1);
      return { startDate: `${lm}-01`, endDate: `${lm}-31` };
    }
    case "last_3_months":
      return { startDate: `${addMonths(curMonth, -2)}-01` };
    case "this_year":
      return { startDate: `${year}-01-01`, endDate: `${year}-12-31` };
    case "last_year":
      return { startDate: `${year - 1}-01-01`, endDate: `${year - 1}-12-31` };
    default:
      return {};
  }
}

export function RegisterScreen({ accountId }: { accountId?: string }) {
  const {
    plan,
    accounts,
    flagLabels,
    dataVersion,
    canUndo,
    canRedo,
    undoBusy,
    undo,
    redo,
    refreshAccounts,
    bumpDataVersion,
    openEditAccount,
    openAddAccount,
  } = usePlan();

  const currentAccount = accountId
    ? accounts.find((a) => a.id === accountId)
    : undefined;
  const isAllAccounts = !accountId;

  const [transactions, setTransactions] = useState<TransactionRowDTO[]>([]);
  const [scheduled, setScheduled] = useState<ScheduledTransactionDTO[]>([]);
  const [scheduledOpen, setScheduledOpen] = useState(true);
  const [editingScheduledId, setEditingScheduledId] = useState<string | null>(
    null,
  );
  const [clearedBalance, setClearedBalance] = useState("0");
  const [unclearedBalance, setUnclearedBalance] = useState("0");
  const [workingBalance, setWorkingBalance] = useState("0");
  const [payees, setPayees] = useState<PayeeOptionDTO[]>([]);
  const [categories, setCategories] = useState<CategoryOptionDTO[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & View Options
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [showReconciled, setShowReconciled] = useState(true);
  const [showRunningBalance, setShowRunningBalance] = useState(true);
  const [showFlags, setShowFlags] = useState(true);
  const [showImages, setShowImages] = useState(false);
  const [loanTab, setLoanTab] = useState<"overview" | "activity">("overview");
  const [attachmentTxId, setAttachmentTxId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortColumn>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  // Selection & Interactive states
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lastCheckedIndex, setLastCheckedIndex] = useState<number | null>(null);
  const [addingTx, setAddingTx] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [flagChordArmed, setFlagChordArmed] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (accountId) params.set("accountId", accountId);
      if (!showReconciled) params.set("showReconciled", "false");
      if (search.trim()) params.set("search", search.trim());
      params.set("sortBy", sortBy);
      params.set("sortDir", sortDir);

      if (datePreset === "custom") {
        if (customFrom) params.set("startDate", customFrom);
        if (customTo) params.set("endDate", customTo);
      } else {
        const range = computePresetDates(datePreset);
        if (range.startDate) params.set("startDate", range.startDate);
        if (range.endDate) params.set("endDate", range.endDate);
      }

      const schedParams = new URLSearchParams();
      if (accountId) schedParams.set("accountId", accountId);
      schedParams.set("autoPost", "true");

      const [schedRes, txRes, payeeRes, catRes] = await Promise.all([
        apiFetch<{ scheduled: ScheduledTransactionDTO[] }>(
          `/api/plans/${plan.id}/scheduled?${schedParams.toString()}`,
        ),
        apiFetch<{
          transactions: TransactionRowDTO[];
          clearedBalance: string;
          unclearedBalance: string;
          workingBalance: string;
        }>(`/api/plans/${plan.id}/transactions?${params.toString()}`),
        apiFetch<{ payees: PayeeOptionDTO[] }>(`/api/plans/${plan.id}/payees`),
        apiFetch<{ categories: CategoryOptionDTO[] }>(
          `/api/plans/${plan.id}/categories`,
        ),
      ]);

      setScheduled(schedRes.scheduled);
      setTransactions(txRes.transactions);
      setClearedBalance(txRes.clearedBalance);
      setUnclearedBalance(txRes.unclearedBalance);
      setWorkingBalance(txRes.workingBalance);
      setPayees(payeeRes.payees);
      setCategories(catRes.categories);
    } finally {
      setLoading(false);
    }
  }, [
    plan.id,
    accountId,
    showReconciled,
    search,
    sortBy,
    sortDir,
    datePreset,
    customFrom,
    customTo,
  ]);

  useEffect(() => {
    fetchData();
  }, [fetchData, dataVersion]);

  const runBulkAction = useCallback(
    async (
      payload: Record<string, unknown>,
      confirmReconciled = false,
    ) => {
      try {
        await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
          method: "POST",
          body: JSON.stringify({
            ...payload,
            ...(confirmReconciled ? { confirmReconciledEdit: true } : {}),
          }),
        });
        setSelectedIds([]);
        await Promise.all([fetchData(), refreshAccounts()]);
        bumpDataVersion();
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.code === "RECONCILED_CONFIRM_REQUIRED"
        ) {
          if (
            window.confirm(
              "Selection includes reconciled transactions. Proceed anyway?",
            )
          ) {
            await runBulkAction(payload, true);
          }
          return;
        }
        if (err instanceof ApiError) {
          window.alert(err.message);
        }
      }
    },
    [plan.id, fetchData, refreshAccounts, bumpDataVersion],
  );

  // Full Register Keyboard Shortcuts (FR-017, FR-067)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      // Flag chord: Shift+F then 0-6
      if (flagChordArmed) {
        setFlagChordArmed(false);
        const idx = Number(e.key);
        if (!Number.isNaN(idx) && idx >= 0 && idx <= 6 && selectedIds.length > 0) {
          e.preventDefault();
          const color = idx === 0 ? null : (FLAG_COLORS[idx - 1] ?? null);
          void runBulkAction({
            action: "set_flag",
            transactionIds: selectedIds,
            flagColor: color,
          });
          return;
        }
      }

      if (e.key === "Escape") {
        setSelectedIds([]);
        setAddingTx(false);
        setEditingTxId(null);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedIds(transactions.map((t) => t.id));
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setEditingTxId(null);
        setAddingTx(true);
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === "e" && currentAccount) {
        e.preventDefault();
        setReconcileOpen(true);
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        void runBulkAction({ action: "approve_all", accountId });
        return;
      }
      if (selectedIds.length === 0) return;

      if (e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFlagChordArmed(true);
        return;
      }
      if (!e.shiftKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        void runBulkAction({ action: "approve", transactionIds: selectedIds });
      } else if (e.shiftKey && e.key.toLowerCase() === "r") {
        e.preventDefault();
        void runBulkAction({ action: "reject", transactionIds: selectedIds });
      } else if (!e.shiftKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        void runBulkAction({
          action: "toggle_cleared",
          transactionIds: selectedIds,
        });
      } else if (e.shiftKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        void runBulkAction({ action: "duplicate", transactionIds: selectedIds });
      } else if (!e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        void runBulkAction({ action: "match", transactionIds: selectedIds });
      } else if (e.shiftKey && e.key.toLowerCase() === "u") {
        e.preventDefault();
        void runBulkAction({ action: "unmatch", transactionIds: selectedIds });
      } else if (!e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const input = window.prompt(
          "Categorize selected transactions (enter exact category name, or leave blank to clear):",
        );
        if (input !== null) {
          const trimmed = input.trim().toLowerCase();
          if (!trimmed) {
            void runBulkAction({
              action: "categorize",
              transactionIds: selectedIds,
              categoryId: null,
            });
          } else {
            const match = categories.find(
              (c) => c.name.toLowerCase() === trimmed,
            );
            if (match) {
              void runBulkAction({
                action: "categorize",
                transactionIds: selectedIds,
                categoryId: match.id,
              });
            } else {
              window.alert(`Category "${input}" not found.`);
            }
          }
        }
      } else if (e.shiftKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        const firstTx = transactions.find((t) => t.id === selectedIds[0]);
        if (firstTx) {
          void apiFetch(`/api/plans/${plan.id}/scheduled`, {
            method: "POST",
            body: JSON.stringify({
              accountId: firstTx.accountId,
              nextOccurrenceDate: firstTx.date,
              frequency: "monthly",
              payeeId: firstTx.payeeId,
              payeeName: firstTx.payeeName,
              categoryId: firstTx.categoryId,
              memo: firstTx.memo,
              amountMilliunits: firstTx.amountMilliunits,
              flagColor: firstTx.flagColor,
            }),
          }).then(() => {
            setSelectedIds([]);
            void fetchData();
            bumpDataVersion();
          });
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (window.confirm(`Delete ${selectedIds.length} transaction(s)?`)) {
          void runBulkAction({ action: "delete", transactionIds: selectedIds });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    currentAccount,
    accountId,
    selectedIds,
    transactions,
    categories,
    plan.id,
    flagChordArmed,
    runBulkAction,
    fetchData,
    bumpDataVersion,
  ]);

  const rowVirtualizer = useVirtualizer({
    count: transactions.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: (index) => {
      const tx = transactions[index];
      if (!tx) return 44;
      if (tx.id === editingTxId) return 220;
      let h = 44;
      if (tx.isSplit && tx.subTransactions.length > 0) {
        h += tx.subTransactions.length * 26;
      }
      if (showImages && tx.attachments && tx.attachments.length > 0) {
        h += 68;
      }
      return h;
    },
    overscan: 12,
  });

  const handleSort = (col: SortColumn) => {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir(col === "date" ? "desc" : "asc");
    }
  };

  const handleCreateTx = async (
    payload: TransactionDraftPayload,
    addAnother: boolean,
  ) => {
    const isScheduled =
      payload.frequency !== "never" || payload.date > todayIsoDate();

    if (isScheduled) {
      await apiFetch(`/api/plans/${plan.id}/scheduled`, {
        method: "POST",
        body: JSON.stringify({
          accountId: payload.accountId,
          nextOccurrenceDate: payload.date,
          frequency: payload.frequency,
          payeeId: payload.payeeId,
          payeeName: payload.payeeName,
          categoryId: payload.categoryId,
          memo: payload.memo,
          amountMilliunits: payload.amountMilliunits,
          flagColor: payload.flagColor,
        }),
      });
    } else {
      await apiFetch(`/api/plans/${plan.id}/transactions`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    if (!addAnother) setAddingTx(false);
    await Promise.all([fetchData(), refreshAccounts()]);
    bumpDataVersion();
  };

  const handleUpdateTx = async (
    txId: string,
    payload: TransactionDraftPayload,
    confirmReconciled = false,
  ) => {
    try {
      await apiFetch(`/api/plans/${plan.id}/transactions/${txId}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...payload,
          confirmReconciledEdit: confirmReconciled,
        }),
      });
      setEditingTxId(null);
      await Promise.all([fetchData(), refreshAccounts()]);
      bumpDataVersion();
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === "RECONCILED_CONFIRM_REQUIRED"
      ) {
        if (
          window.confirm(
            "This transaction is already Reconciled. Save changes anyway?",
          )
        ) {
          await handleUpdateTx(txId, payload, true);
        }
        return;
      }
      throw err;
    }
  };

  const handleToggleCleared = async (tx: TransactionRowDTO) => {
    try {
      await apiFetch(`/api/plans/${plan.id}/transactions/${tx.id}/cleared`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      await Promise.all([fetchData(), refreshAccounts()]);
      bumpDataVersion();
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === "RECONCILED_CONFIRM_REQUIRED"
      ) {
        if (
          window.confirm(
            "This transaction is locked as Reconciled. Unlock and mark it uncleared?",
          )
        ) {
          await apiFetch(`/api/plans/${plan.id}/transactions/${tx.id}/cleared`, {
            method: "POST",
            body: JSON.stringify({ confirmReconciledEdit: true }),
          });
          await Promise.all([fetchData(), refreshAccounts()]);
          bumpDataVersion();
        }
      }
    }
  };

  const handleDeleteTx = async (tx: TransactionRowDTO) => {
    if (!window.confirm("Delete this transaction?")) return;
    try {
      await apiFetch(`/api/plans/${plan.id}/transactions/${tx.id}`, {
        method: "DELETE",
      });
      await Promise.all([fetchData(), refreshAccounts()]);
      bumpDataVersion();
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === "RECONCILED_CONFIRM_REQUIRED"
      ) {
        if (
          window.confirm(
            "This transaction is Reconciled. Delete it anyway?",
          )
        ) {
          await apiFetch(
            `/api/plans/${plan.id}/transactions/${tx.id}?confirmReconciledEdit=true`,
            { method: "DELETE" },
          );
          await Promise.all([fetchData(), refreshAccounts()]);
          bumpDataVersion();
        }
      }
    }
  };

  const handleEnterScheduledNow = async (schedId: string) => {
    await apiFetch(`/api/plans/${plan.id}/scheduled/${schedId}`, {
      method: "POST",
    });
    await Promise.all([fetchData(), refreshAccounts()]);
    bumpDataVersion();
  };

  const handleUpdateScheduled = async (
    schedId: string,
    payload: TransactionDraftPayload,
  ) => {
    await apiFetch(`/api/plans/${plan.id}/scheduled/${schedId}`, {
      method: "PATCH",
      body: JSON.stringify({
        accountId: payload.accountId,
        nextOccurrenceDate: payload.date,
        frequency: payload.frequency,
        ...(payload.payeeId
          ? { payeeId: payload.payeeId }
          : { payeeName: payload.payeeName }),
        categoryId: payload.categoryId,
        memo: payload.memo,
        amountMilliunits: payload.amountMilliunits,
        flagColor: payload.flagColor,
      }),
    });
    setEditingScheduledId(null);
    await fetchData();
    bumpDataVersion();
  };

  const handleDeleteScheduled = async (schedId: string) => {
    if (!window.confirm("Delete this scheduled transaction?")) return;
    await apiFetch(`/api/plans/${plan.id}/scheduled/${schedId}`, {
      method: "DELETE",
    });
    if (editingScheduledId === schedId) setEditingScheduledId(null);
    await fetchData();
    bumpDataVersion();
  };

  const handleToggleStar = async () => {
    if (!currentAccount) return;
    await apiFetch(`/api/plans/${plan.id}/accounts/${currentAccount.id}`, {
      method: "PATCH",
      body: JSON.stringify({ starred: !currentAccount.starred }),
    });
    await refreshAccounts();
  };

  const handleCheckRow = (idx: number, txId: string, shiftKey: boolean) => {
    if (shiftKey && lastCheckedIndex !== null) {
      const start = Math.min(lastCheckedIndex, idx);
      const end = Math.max(lastCheckedIndex, idx);
      const rangeIds = transactions.slice(start, end + 1).map((t) => t.id);
      setSelectedIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
    } else {
      setSelectedIds((prev) =>
        prev.includes(txId)
          ? prev.filter((id) => id !== txId)
          : [...prev, txId],
      );
    }
    setLastCheckedIndex(idx);
  };

  const openAccounts = accounts.filter((a) => !a.closed);
  const defaultNewAccountId =
    accountId ?? openAccounts[0]?.id ?? accounts[0]?.id ?? "";
  const unapprovedCount = transactions.filter((t) => !t.approved).length;
  const allChecked =
    transactions.length > 0 && selectedIds.length === transactions.length;

  const SortIcon = ({ col }: { col: SortColumn }) => {
    if (sortBy !== col) return null;
    return sortDir === "asc" ? (
      <ArrowUp className="inline h-3 w-3" />
    ) : (
      <ArrowDown className="inline h-3 w-3" />
    );
  };

  const flagCol = showFlags ? "32px " : "";
  const gridTemplateColumns = isAllAccounts
    ? `28px ${flagCol}115px 96px minmax(130px, 1fr) minmax(130px, 1fr) minmax(110px, 1fr) 100px 100px 104px`
    : showRunningBalance
      ? `28px ${flagCol}96px minmax(140px, 1fr) minmax(140px, 1fr) minmax(110px, 1fr) 100px 100px 105px 104px`
      : `28px ${flagCol}96px minmax(140px, 1fr) minmax(140px, 1fr) minmax(130px, 1fr) 105px 105px 104px`;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      {/* Account Header */}
      <header className="border-b border-slate-200 bg-white px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              {currentAccount ? currentAccount.name : "All Accounts"}
            </h1>
            {currentAccount && (
              <>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                  {ACCOUNT_TYPE_META[currentAccount.accountType].label}
                </span>
                <button
                  type="button"
                  onClick={handleToggleStar}
                  title={
                    currentAccount.starred ? "Unstar account" : "Star account"
                  }
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-amber-500"
                >
                  <Star
                    className={`h-4 w-4 ${
                      currentAccount.starred
                        ? "fill-amber-400 text-amber-400"
                        : ""
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => openEditAccount(currentAccount)}
                  title="Edit Account"
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-3">
            {unapprovedCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  runBulkAction({ action: "approve_all", accountId })
                }
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Approve All ({unapprovedCount})
              </button>
            )}
            {currentAccount && (
              <>
                <span className="text-xs text-slate-500">
                  {formatRelativeDaysAgo(currentAccount.lastReconciledAt)}
                </span>
                <button
                  type="button"
                  onClick={() => setReconcileOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50"
                >
                  <Lock className="h-3.5 w-3.5 text-teal-600" />
                  Reconcile
                </button>
              </>
            )}
          </div>
        </div>

        {/* Balance Equation Bar */}
        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
          <div>
            <span className="text-slate-500">Cleared Balance: </span>
            <span
              data-money="true"
              className="font-bold tabular-nums text-slate-900"
            >
              {formatMoney(BigInt(clearedBalance), plan)}
            </span>
          </div>
          <span className="text-slate-300">+</span>
          <div>
            <span className="text-slate-500">Uncleared Balance: </span>
            <span
              data-money="true"
              className="font-bold tabular-nums text-slate-900"
            >
              {formatMoney(BigInt(unclearedBalance), plan)}
            </span>
          </div>
          <span className="text-slate-300">=</span>
          <div>
            <span className="text-slate-500">Working Balance: </span>
            <span
              data-money="true"
              className={`font-extrabold tabular-nums ${
                BigInt(workingBalance) < 0n
                  ? "text-rose-700"
                  : "text-emerald-700"
              }`}
            >
              {formatMoney(BigInt(workingBalance), plan)}
            </span>
          </div>

          {currentAccount?.accountGroup === "loan" && (
            <div className="ml-auto inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setLoanTab("overview")}
                className={`rounded-md px-3 py-1 font-semibold transition ${
                  loanTab === "overview"
                    ? "bg-white text-teal-700 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Overview &amp; Payoff Simulator
              </button>
              <button
                type="button"
                onClick={() => setLoanTab("activity")}
                className={`rounded-md px-3 py-1 font-semibold transition ${
                  loanTab === "activity"
                    ? "bg-white text-teal-700 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Activity ({transactions.length})
              </button>
            </div>
          )}
        </div>
      </header>

      {currentAccount?.accountGroup === "loan" && loanTab === "overview" ? (
        <LoanPayoffView
          plan={plan}
          account={currentAccount}
          onAccountUpdated={async () => {
            await Promise.all([refreshAccounts(), fetchData()]);
            bumpDataVersion();
          }}
        />
      ) : (
        <>
          {/* Register Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {accounts.length === 0 ? (
            <button
              type="button"
              onClick={openAddAccount}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Your First Account
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditingTxId(null);
                  setAddingTx(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-teal-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Transaction
              </button>

              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <FileUp className="h-3.5 w-3.5 text-slate-500" />
                File Import
              </button>
            </>
          )}

          {/* Undo / Redo */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
            <button
              type="button"
              disabled={!canUndo || undoBusy}
              onClick={undo}
              title="Undo (⌘Z)"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <span className="h-4 w-px bg-slate-200" />
            <button
              type="button"
              disabled={!canRedo || undoBusy}
              onClick={redo}
              title="Redo (⌘⇧Z)"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Bulk Edit Dropdown (FR-067) */}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                Edit{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                sideOffset={6}
                align="start"
                className="z-50 w-56 rounded-xl border border-slate-200 bg-white p-1.5 text-xs text-slate-900 shadow-xl"
              >
                <DropdownMenu.Item
                  onSelect={() =>
                    runBulkAction({
                      action: "approve",
                      transactionIds: selectedIds,
                    })
                  }
                  className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
                >
                  <span>Approve</span>
                  <span className="font-mono text-slate-400">A</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() =>
                    runBulkAction({
                      action: "reject",
                      transactionIds: selectedIds,
                    })
                  }
                  className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
                >
                  <span>Reject Unapproved</span>
                  <span className="font-mono text-slate-400">⇧R</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() =>
                    runBulkAction({
                      action: "toggle_cleared",
                      transactionIds: selectedIds,
                    })
                  }
                  className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
                >
                  <span>Toggle Cleared</span>
                  <span className="font-mono text-slate-400">C</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() =>
                    runBulkAction({
                      action: "duplicate",
                      transactionIds: selectedIds,
                    })
                  }
                  className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
                >
                  <span>Duplicate</span>
                  <span className="font-mono text-slate-400">⇧D</span>
                </DropdownMenu.Item>
                {selectedIds.length === 2 && (
                  <DropdownMenu.Item
                    onSelect={() =>
                      runBulkAction({
                        action: "match",
                        transactionIds: selectedIds,
                      })
                    }
                    className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
                  >
                    <span>Match Selected (2)</span>
                    <span className="font-mono text-slate-400">M</span>
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Item
                  onSelect={() =>
                    runBulkAction({
                      action: "unmatch",
                      transactionIds: selectedIds,
                    })
                  }
                  className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
                >
                  <span>Unmatch</span>
                  <span className="font-mono text-slate-400">⇧U</span>
                </DropdownMenu.Item>

                <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />
                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100">
                    <span>Categorize</span>
                    <span className="inline-flex items-center gap-1 font-mono text-slate-400">
                      K <ChevronRight className="h-3 w-3" />
                    </span>
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.SubContent className="z-50 max-h-64 w-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 text-xs text-slate-900 shadow-xl">
                      <DropdownMenu.Item
                        onSelect={() =>
                          runBulkAction({
                            action: "categorize",
                            transactionIds: selectedIds,
                            categoryId: null,
                          })
                        }
                        className="cursor-pointer rounded-lg px-2.5 py-1.5 italic text-slate-500 outline-none hover:bg-slate-100"
                      >
                        Uncategorized (Clear)
                      </DropdownMenu.Item>
                      {categories.map((cat) => (
                        <DropdownMenu.Item
                          key={cat.id}
                          onSelect={() =>
                            runBulkAction({
                              action: "categorize",
                              transactionIds: selectedIds,
                              categoryId: cat.id,
                            })
                          }
                          className="cursor-pointer truncate rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
                        >
                          {cat.groupName ? `${cat.groupName}: ` : ""}
                          {cat.name}
                        </DropdownMenu.Item>
                      ))}
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Portal>
                </DropdownMenu.Sub>

                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100">
                    <span>Move to Account</span>
                    <ChevronRight className="h-3 w-3 text-slate-400" />
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.SubContent className="z-50 max-h-60 w-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 text-xs text-slate-900 shadow-xl">
                      {openAccounts.map((acc) => (
                        <DropdownMenu.Item
                          key={acc.id}
                          onSelect={() =>
                            runBulkAction({
                              action: "move_account",
                              transactionIds: selectedIds,
                              targetAccountId: acc.id,
                            })
                          }
                          className="cursor-pointer truncate rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
                        >
                          {acc.name}
                        </DropdownMenu.Item>
                      ))}
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Portal>
                </DropdownMenu.Sub>

                <DropdownMenu.Item
                  onSelect={() => {
                    const firstTx = transactions.find(
                      (t) => t.id === selectedIds[0],
                    );
                    if (!firstTx) return;
                    void apiFetch(`/api/plans/${plan.id}/scheduled`, {
                      method: "POST",
                      body: JSON.stringify({
                        accountId: firstTx.accountId,
                        nextOccurrenceDate: firstTx.date,
                        frequency: "monthly",
                        payeeId: firstTx.payeeId,
                        payeeName: firstTx.payeeName,
                        categoryId: firstTx.categoryId,
                        memo: firstTx.memo,
                        amountMilliunits: firstTx.amountMilliunits,
                        flagColor: firstTx.flagColor,
                      }),
                    }).then(() => {
                      setSelectedIds([]);
                      void fetchData();
                      bumpDataVersion();
                    });
                  }}
                  className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
                >
                  <span>Make Repeating (Monthly)</span>
                  <span className="font-mono text-slate-400">⇧T</span>
                </DropdownMenu.Item>

                <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase text-slate-400">
                  Set Flag
                </div>
                <div className="flex items-center gap-1 px-2 py-1">
                  <button
                    type="button"
                    onClick={() =>
                      runBulkAction({
                        action: "set_flag",
                        transactionIds: selectedIds,
                        flagColor: null,
                      })
                    }
                    className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-500 hover:bg-slate-100"
                  >
                    None
                  </button>
                  {FLAG_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      title={flagLabels[color]}
                      onClick={() =>
                        runBulkAction({
                          action: "set_flag",
                          transactionIds: selectedIds,
                          flagColor: color,
                        })
                      }
                      className={`h-5 w-5 rounded-full ${FLAG_COLOR_STYLES[color].dot} hover:scale-110`}
                    />
                  ))}
                </div>

                <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />
                <DropdownMenu.Item
                  onSelect={() => {
                    if (
                      window.confirm(
                        `Delete ${selectedIds.length} transaction(s)?`,
                      )
                    ) {
                      void runBulkAction({
                        action: "delete",
                        transactionIds: selectedIds,
                      });
                    }
                  }}
                  className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 text-red-600 outline-none hover:bg-red-50"
                >
                  <span>Delete Selected</span>
                  <span className="font-mono">Del</span>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>

          {/* View Options Popover */}
          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Filter className="h-3.5 w-3.5 text-slate-500" />
                View
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                sideOffset={6}
                align="start"
                className="z-50 w-72 rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-xl"
              >
                <div className="mb-2 font-semibold text-slate-800">
                  Date Range
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ["all", "All Dates"],
                      ["this_month", "This Month"],
                      ["last_month", "Last Month"],
                      ["last_3_months", "Latest 3 Months"],
                      ["this_year", "This Year"],
                      ["last_year", "Last Year"],
                    ] as Array<[DatePreset, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setDatePreset(id)}
                      className={`rounded-md px-2 py-1 text-left transition ${
                        datePreset === id
                          ? "bg-teal-600 font-semibold text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                      From
                    </label>
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => {
                        setCustomFrom(e.target.value);
                        setDatePreset("custom");
                      }}
                      className="w-full rounded border border-slate-300 px-1.5 py-1 text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                      To
                    </label>
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => {
                        setCustomTo(e.target.value);
                        setDatePreset("custom");
                      }}
                      className="w-full rounded border border-slate-300 px-1.5 py-1 text-[11px]"
                    />
                  </div>
                </div>

                <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                  <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={showReconciled}
                      onChange={(e) => setShowReconciled(e.target.checked)}
                    />
                    Show Reconciled Transactions
                  </label>
                  {!isAllAccounts && (
                    <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                      <input
                        type="checkbox"
                        checked={showRunningBalance}
                        onChange={(e) =>
                          setShowRunningBalance(e.target.checked)
                        }
                      />
                      Show Running Balance
                    </label>
                  )}
                  <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={showFlags}
                      onChange={(e) => setShowFlags(e.target.checked)}
                    />
                    Show Flags
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={showImages}
                      onChange={(e) => setShowImages(e.target.checked)}
                    />
                    Show Images (Receipt Previews)
                  </label>
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>

        {/* Search Input */}
        <div className="relative w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search payee, category, memo..."
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Inline Add Transaction Form */}
      {addingTx && defaultNewAccountId && (
        <TransactionFormRow
          plan={plan}
          accounts={accounts}
          defaultAccountId={defaultNewAccountId}
          showAccountColumn={isAllAccounts}
          payees={payees}
          categories={categories}
          flagLabels={flagLabels}
          onSave={handleCreateTx}
          onCancel={() => setAddingTx(false)}
        />
      )}

      {/* Collapsible Scheduled Transactions Drawer (FR-063) */}
      {scheduled.length > 0 && (
        <div className="border-b border-slate-200 bg-blue-50/40">
          <button
            type="button"
            onClick={() => setScheduledOpen((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-2 text-xs font-bold text-blue-900 hover:bg-blue-50"
          >
            <span className="flex items-center gap-1.5">
              {scheduledOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <CalendarClock className="h-3.5 w-3.5 text-blue-600" />
              Scheduled Transactions ({scheduled.length})
            </span>
          </button>

          {scheduledOpen && (
            <div className="divide-y divide-blue-100 border-t border-blue-100">
              {scheduled.map((s) => {
                if (editingScheduledId === s.id) {
                  return (
                    <TransactionFormRow
                      key={s.id}
                      plan={plan}
                      accounts={accounts}
                      defaultAccountId={s.accountId}
                      showAccountColumn={isAllAccounts}
                      payees={payees}
                      categories={categories}
                      flagLabels={flagLabels}
                      initialScheduled={s}
                      onSave={(payload) => handleUpdateScheduled(s.id, payload)}
                      onCancel={() => setEditingScheduledId(null)}
                    />
                  );
                }

                const amt = BigInt(s.amountMilliunits);
                return (
                  <div
                    key={s.id}
                    onClick={() => {
                      setAddingTx(false);
                      setEditingTxId(null);
                      setEditingScheduledId(s.id);
                    }}
                    className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-6 py-2 text-xs text-slate-700 transition hover:bg-blue-50/80"
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      {s.flagColor && (
                        <Flag
                          className={`h-3.5 w-3.5 ${FLAG_COLOR_STYLES[s.flagColor].dot}`}
                        />
                      )}
                      <span className="font-semibold tabular-nums text-blue-800">
                        {formatDate(s.nextOccurrenceDate, plan.dateFormat)}
                      </span>
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                        {SCHEDULED_FREQUENCY_LABELS[s.frequency]}
                      </span>
                      {isAllAccounts && (
                        <span className="font-medium text-slate-600">
                          {s.accountName}
                        </span>
                      )}
                      <span className="font-semibold text-slate-900">
                        {s.payeeName || "—"}
                      </span>
                      <span className="text-slate-600">
                        {s.categoryName || "Uncategorized"}
                      </span>
                      {s.memo && (
                        <span className="text-slate-400">• {s.memo}</span>
                      )}
                    </div>

                    <div
                      className="flex items-center gap-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span
                        data-money="true"
                        className={`font-bold tabular-nums ${
                          amt >= 0n ? "text-emerald-700" : "text-slate-900"
                        }`}
                      >
                        {formatMoney(amt, plan)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleEnterScheduledNow(s.id)}
                        title="Enter Now (E)"
                        className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50"
                      >
                        <Play className="h-3 w-3" />
                        Enter Now
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingTx(false);
                          setEditingTxId(null);
                          setEditingScheduledId(s.id);
                        }}
                        title="Edit scheduled transaction"
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteScheduled(s.id)}
                        title="Delete scheduled transaction"
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Table Header */}
      <div
        style={{ gridTemplateColumns }}
        className="grid items-center border-b border-slate-200 bg-slate-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500"
      >
        <div>
          <input
            type="checkbox"
            checked={allChecked}
            aria-label="Select all transactions"
            onChange={() =>
              setSelectedIds(allChecked ? [] : transactions.map((t) => t.id))
            }
            className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
          />
        </div>
        {showFlags && (
          <div className="flex justify-center">
            <Flag className="h-3 w-3 text-slate-400" />
          </div>
        )}
        {isAllAccounts && (
          <button
            type="button"
            onClick={() => handleSort("account")}
            className="text-left hover:text-slate-900"
          >
            Account <SortIcon col="account" />
          </button>
        )}
        <button
          type="button"
          onClick={() => handleSort("date")}
          className="text-left hover:text-slate-900"
        >
          Date <SortIcon col="date" />
        </button>
        <button
          type="button"
          onClick={() => handleSort("payee")}
          className="text-left hover:text-slate-900"
        >
          Payee <SortIcon col="payee" />
        </button>
        <button
          type="button"
          onClick={() => handleSort("category")}
          className="text-left hover:text-slate-900"
        >
          Category <SortIcon col="category" />
        </button>
        <button
          type="button"
          onClick={() => handleSort("memo")}
          className="text-left hover:text-slate-900"
        >
          Memo <SortIcon col="memo" />
        </button>
        <button
          type="button"
          onClick={() => handleSort("outflow")}
          className="text-right hover:text-slate-900"
        >
          Outflow <SortIcon col="outflow" />
        </button>
        <button
          type="button"
          onClick={() => handleSort("inflow")}
          className="text-right hover:text-slate-900"
        >
          Inflow <SortIcon col="inflow" />
        </button>
        {!isAllAccounts && showRunningBalance && (
          <div className="text-right">Balance</div>
        )}
        <button
          type="button"
          onClick={() => handleSort("cleared")}
          className="text-right hover:text-slate-900"
        >
          Clr <SortIcon col="cleared" />
        </button>
      </div>

      {/* Virtualized Transaction List */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto">
        {loading && transactions.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            Loading transactions...
          </div>
        ) : transactions.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500">
            No transactions match your current filter. Click{" "}
            <strong>Add Transaction</strong> or <strong>File Import</strong> to
            add entries.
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
              const isSelected = selectedIds.includes(tx.id);
              const amt = BigInt(tx.amountMilliunits);
              const outflowAmt = amt < 0n ? absBigInt(amt) : null;
              const inflowAmt = amt > 0n ? amt : null;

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
                      onSave={(payload) => handleUpdateTx(tx.id, payload)}
                      onCancel={() => setEditingTxId(null)}
                    />
                  ) : (
                    <div
                      className={`border-b border-slate-100 ${
                        isSelected
                          ? "bg-teal-50/70"
                          : !tx.approved
                            ? "bg-blue-50/30 hover:bg-blue-50/60"
                            : "hover:bg-slate-50/90"
                      }`}
                    >
                      <div
                        style={{ gridTemplateColumns }}
                        onClick={() => {
                          setAddingTx(false);
                          setEditingTxId(tx.id);
                        }}
                        className="group grid cursor-pointer items-center px-4 py-2.5 text-xs"
                      >
                        <div onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCheckRow(vRow.index, tx.id, e.shiftKey);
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
                            <DropdownMenu.Root>
                              <DropdownMenu.Trigger asChild>
                                <button
                                  type="button"
                                  title={
                                    tx.flagColor
                                      ? flagLabels[tx.flagColor]
                                      : "Set flag"
                                  }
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
                              </DropdownMenu.Trigger>
                              <DropdownMenu.Portal>
                                <DropdownMenu.Content
                                  sideOffset={4}
                                  align="start"
                                  className="z-50 w-40 rounded-xl border border-slate-200 bg-white p-1 text-xs shadow-xl"
                                >
                                  <DropdownMenu.Item
                                    onSelect={() =>
                                      runBulkAction({
                                        action: "set_flag",
                                        transactionIds: [tx.id],
                                        flagColor: null,
                                      })
                                    }
                                    className="cursor-pointer rounded-lg px-2.5 py-1.5 text-slate-600 outline-none hover:bg-slate-100"
                                  >
                                    No Flag
                                  </DropdownMenu.Item>
                                  {FLAG_COLORS.map((color) => (
                                    <DropdownMenu.Item
                                      key={color}
                                      onSelect={() =>
                                        runBulkAction({
                                          action: "set_flag",
                                          transactionIds: [tx.id],
                                          flagColor: color,
                                        })
                                      }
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
                                void runBulkAction({
                                  action: "approve",
                                  transactionIds: [tx.id],
                                });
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
                              <span className="italic text-slate-400">
                                No payee
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="truncate pr-2 text-slate-700">
                          {tx.categoryName ? (
                            tx.categoryName
                          ) : !tx.accountOnBudget ||
                            tx.isTransfer ||
                            tx.payeeName === "Starting Balance" ? (
                            <span className="italic text-slate-400">
                              Category not needed
                            </span>
                          ) : (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                              Needs Category
                            </span>
                          )}
                        </div>
                        <div className="truncate pr-2 text-slate-500">
                          {tx.memo}
                        </div>
                        <div
                          data-money="true"
                          className="text-right font-medium tabular-nums text-slate-900"
                        >
                          {outflowAmt !== null
                            ? formatMoney(outflowAmt, plan)
                            : ""}
                        </div>
                        <div
                          data-money="true"
                          className="text-right font-medium tabular-nums text-emerald-700"
                        >
                          {inflowAmt !== null
                            ? formatMoney(inflowAmt, plan)
                            : ""}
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
                            {formatMoney(
                              BigInt(tx.runningBalance ?? "0"),
                              plan,
                            )}
                          </div>
                        )}
                        <div
                          className="flex items-center justify-end gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setAttachmentTxId(tx.id)}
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
                            onClick={() => handleToggleCleared(tx)}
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
                            onClick={() => handleDeleteTx(tx)}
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
                                    (s.transferTransactionId
                                      ? "Transfer"
                                      : "Uncategorized")}
                                </div>
                                <div className="truncate text-slate-500">
                                  {s.memo}
                                </div>
                                <div
                                  data-money="true"
                                  className="text-right tabular-nums"
                                >
                                  {sAmt < 0n
                                    ? formatMoney(absBigInt(sAmt), plan)
                                    : ""}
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
                                onClick={() => setAttachmentTxId(tx.id)}
                                title={att.fileName}
                                className="h-12 w-16 overflow-hidden rounded-md border border-slate-200 bg-white shadow-2xs hover:border-teal-500"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={att.url}
                                  alt={att.fileName}
                                  className="h-full w-full object-cover"
                                />
                              </button>
                            ) : (
                              <button
                                key={att.id}
                                type="button"
                                onClick={() => setAttachmentTxId(tx.id)}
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
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
        </>
      )}

      {/* Modals */}
      {currentAccount && (
        <ReconcileModal
          open={reconcileOpen}
          onOpenChange={setReconcileOpen}
          plan={plan}
          account={currentAccount}
          clearedBalance={BigInt(clearedBalance)}
          onReconciled={async () => {
            await Promise.all([fetchData(), refreshAccounts()]);
            bumpDataVersion();
          }}
        />
      )}

      {defaultNewAccountId && (
        <FileImportModal
          open={importOpen}
          onOpenChange={setImportOpen}
          plan={plan}
          accounts={accounts}
          defaultAccountId={defaultNewAccountId}
          onImported={async () => {
            await Promise.all([fetchData(), refreshAccounts()]);
            bumpDataVersion();
          }}
        />
      )}

      {attachmentTxId && (() => {
        const attTx = transactions.find((t) => t.id === attachmentTxId);
        if (!attTx) return null;
        return (
          <ReceiptAttachmentsModal
            open={Boolean(attachmentTxId)}
            onOpenChange={(open) => {
              if (!open) setAttachmentTxId(null);
            }}
            planId={plan.id}
            transactionId={attTx.id}
            transactionLabel={`${attTx.payeeName ?? "Transaction"} • ${formatDate(attTx.date, plan.dateFormat)}`}
            attachments={attTx.attachments}
            onChanged={async () => {
              await fetchData();
              bumpDataVersion();
            }}
          />
        );
      })()}
    </div>
  );
}
