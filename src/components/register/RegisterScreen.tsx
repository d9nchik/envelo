"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Filter,
  Lock,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import {
  ACCOUNT_TYPE_META,
  type CategoryOptionDTO,
  type PayeeOptionDTO,
  type TransactionRowDTO,
} from "@/lib/types";
import { usePlan } from "@/components/shell/PlanProvider";
import {
  addMonths,
  currentMonthKey,
  formatDate,
  formatMoney,
  formatRelativeDaysAgo,
} from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  TransactionFormRow,
  type TransactionDraftPayload,
} from "./TransactionFormRow";
import { ReconcileModal } from "./ReconcileModal";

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
    dataVersion,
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
  const [clearedBalance, setClearedBalance] = useState("0");
  const [unclearedBalance, setUnclearedBalance] = useState("0");
  const [workingBalance, setWorkingBalance] = useState("0");
  const [payees, setPayees] = useState<PayeeOptionDTO[]>([]);
  const [categories, setCategories] = useState<CategoryOptionDTO[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & View Options (FR-068, FR-069, FR-070)
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [showReconciled, setShowReconciled] = useState(true);
  const [showRunningBalance, setShowRunningBalance] = useState(true);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortColumn>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  // Interactive states
  const [addingTx, setAddingTx] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);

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

      const [txRes, payeeRes, catRes] = await Promise.all([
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

  // Register keyboard shortcuts: Shift+N (Add), Shift+E (Reconcile), Cmd/Ctrl+Shift+F (Search)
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
          target.tagName === "SELECT")
      ) {
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setEditingTxId(null);
        setAddingTx(true);
      } else if (e.shiftKey && e.key.toLowerCase() === "e" && currentAccount) {
        e.preventDefault();
        setReconcileOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentAccount]);

  const rowVirtualizer = useVirtualizer({
    count: transactions.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: (index) => {
      const tx = transactions[index];
      if (!tx) return 44;
      if (tx.id === editingTxId) return 210;
      if (tx.isSplit && tx.subTransactions.length > 0) {
        return 44 + tx.subTransactions.length * 26;
      }
      return 44;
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
    await apiFetch(`/api/plans/${plan.id}/transactions`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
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
            "This transaction is already Reconciled. Editing it may affect your reconciled balance. Save changes anyway?",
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
            "This transaction is Reconciled. Deleting it will change your reconciled balance. Delete anyway?",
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

  const handleToggleStar = async () => {
    if (!currentAccount) return;
    await apiFetch(`/api/plans/${plan.id}/accounts/${currentAccount.id}`, {
      method: "PATCH",
      body: JSON.stringify({ starred: !currentAccount.starred }),
    });
    await refreshAccounts();
  };

  const openAccounts = accounts.filter((a) => !a.closed);
  const defaultNewAccountId =
    accountId ?? openAccounts[0]?.id ?? accounts[0]?.id ?? "";

  const SortIcon = ({ col }: { col: SortColumn }) => {
    if (sortBy !== col) return null;
    return sortDir === "asc" ? (
      <ArrowUp className="inline h-3 w-3" />
    ) : (
      <ArrowDown className="inline h-3 w-3" />
    );
  };

  const gridTemplate = isAllAccounts
    ? "grid-cols-[120px_100px_minmax(140px,1fr)_minmax(140px,1fr)_minmax(120px,1fr)_105px_105px_72px]"
    : showRunningBalance
      ? "grid-cols-[100px_minmax(150px,1fr)_minmax(150px,1fr)_minmax(120px,1fr)_105px_105px_110px_72px]"
      : "grid-cols-[100px_minmax(150px,1fr)_minmax(150px,1fr)_minmax(140px,1fr)_110px_110px_72px]";

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      {/* Account Header (FR-052) */}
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

          {currentAccount && (
            <div className="flex items-center gap-3">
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
            </div>
          )}
        </div>

        {/* Balance Equation Bar */}
        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
          <div>
            <span className="text-slate-500">Cleared Balance: </span>
            <span className="font-bold tabular-nums text-slate-900">
              {formatMoney(BigInt(clearedBalance), plan)}
            </span>
          </div>
          <span className="text-slate-300">+</span>
          <div>
            <span className="text-slate-500">Uncleared Balance: </span>
            <span className="font-bold tabular-nums text-slate-900">
              {formatMoney(BigInt(unclearedBalance), plan)}
            </span>
          </div>
          <span className="text-slate-300">=</span>
          <div>
            <span className="text-slate-500">Working Balance: </span>
            <span
              className={`font-extrabold tabular-nums ${
                BigInt(workingBalance) < 0n
                  ? "text-rose-700"
                  : "text-emerald-700"
              }`}
            >
              {formatMoney(BigInt(workingBalance), plan)}
            </span>
          </div>
        </div>
      </header>

      {/* Register Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2">
        <div className="flex items-center gap-2">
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
          )}

          {/* View Options Popover (FR-068) */}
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
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>

        {/* Search Input (FR-069) */}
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
          onSave={handleCreateTx}
          onCancel={() => setAddingTx(false)}
        />
      )}

      {/* Table Header (Sortable per FR-070) */}
      <div
        className={`grid ${gridTemplate} items-center border-b border-slate-200 bg-slate-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500`}
      >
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

      {/* Virtualized Transaction List (NFR-005) */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto">
        {loading && transactions.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            Loading transactions...
          </div>
        ) : transactions.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500">
            No transactions match your current filter. Click{" "}
            <strong>Add Transaction</strong> to record one.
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
                      initialTx={tx}
                      onSave={(payload) => handleUpdateTx(tx.id, payload)}
                      onCancel={() => setEditingTxId(null)}
                    />
                  ) : (
                    <div className="border-b border-slate-100 hover:bg-slate-50/90">
                      <div
                        onClick={() => {
                          setAddingTx(false);
                          setEditingTxId(tx.id);
                        }}
                        className={`group grid ${gridTemplate} cursor-pointer items-center px-4 py-2.5 text-xs`}
                      >
                        {isAllAccounts && (
                          <div className="truncate pr-2 font-medium text-slate-700">
                            {tx.accountName}
                          </div>
                        )}
                        <div className="tabular-nums text-slate-600">
                          {formatDate(tx.date, plan.dateFormat)}
                        </div>
                        <div className="truncate pr-2 font-medium text-slate-900">
                          {tx.payeeName || (
                            <span className="italic text-slate-400">
                              No payee
                            </span>
                          )}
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
                        <div className="text-right font-medium tabular-nums text-slate-900">
                          {outflowAmt !== null
                            ? formatMoney(outflowAmt, plan)
                            : ""}
                        </div>
                        <div className="text-right font-medium tabular-nums text-emerald-700">
                          {inflowAmt !== null
                            ? formatMoney(inflowAmt, plan)
                            : ""}
                        </div>
                        {!isAllAccounts && showRunningBalance && (
                          <div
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

                      {/* Display Split Sub-Rows */}
                      {tx.isSplit && tx.subTransactions.length > 0 && (
                        <div className="bg-slate-50/70 pb-1.5">
                          {tx.subTransactions.map((s) => {
                            const sAmt = BigInt(s.amountMilliunits);
                            return (
                              <div
                                key={s.id}
                                className={`grid ${gridTemplate} items-center px-4 py-1 text-[11px] text-slate-600`}
                              >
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
                                <div className="text-right tabular-nums">
                                  {sAmt < 0n
                                    ? formatMoney(absBigInt(sAmt), plan)
                                    : ""}
                                </div>
                                <div className="text-right tabular-nums text-emerald-700">
                                  {sAmt > 0n ? formatMoney(sAmt, plan) : ""}
                                </div>
                                {!isAllAccounts && showRunningBalance && <div />}
                                <div />
                              </div>
                            );
                          })}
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

      {/* Reconcile Modal */}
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
    </div>
  );
}
