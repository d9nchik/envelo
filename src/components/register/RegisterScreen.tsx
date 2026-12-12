"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Popover from "@radix-ui/react-popover";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  FileUp,
  Filter,
  Flag,
  Link2,
  Lock,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Play,
  Plus,
  Redo2,
  Search,
  SkipForward,
  Star,
  StickyNote,
  Trash2,
  Undo2,
  X,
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
import { useConfirm, useToast } from "@/components/ui/UiFeedbackProvider";
import {
  addMonths,
  currentMonthKey,
  formatDate,
  formatMoney,
  formatMonthShort,
  formatRelativeDaysAgo,
  todayIsoDate,
} from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { isSystemCreditBalanceRow } from "@/domain/register-search";
import {
  SCHEDULED_FREQUENCY_LABELS,
  type ScheduledFrequency,
} from "@/domain/scheduled-dates";
import { apiFetch, ApiError } from "@/lib/client-api";
import { MoneyInput } from "@/components/ui/MoneyInput";
import {
  TransactionFormRow,
  type TransactionDraftPayload,
} from "./TransactionFormRow";
import { ReconcileModal } from "./ReconcileModal";
import { FileImportModal } from "./FileImportModal";
import { LoanPayoffView } from "./LoanPayoffView";
import { ReceiptAttachmentsModal } from "./ReceiptAttachmentsModal";
import { RegisterSearchBar } from "./RegisterSearchBar";
import { CategoryCombobox } from "./CategoryCombobox";
import { BulkMemoModal } from "./BulkMemoModal";
import { MakeRepeatingModal } from "./MakeRepeatingModal";
import {
  RecordPaymentModal,
  type RecordPaymentPayload,
} from "./RecordPaymentModal";
import { LoanActivityModal } from "./LoanActivityModal";
import { MobileTransactionList } from "./MobileTransactionList";
import { MobileMoreMenu } from "@/components/shell/MobileNavShell";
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

const VALID_DATE_PRESETS = new Set<DatePreset>([
  "all",
  "this_month",
  "last_month",
  "last_3_months",
  "this_year",
  "last_year",
  "custom",
]);

const VALID_SORT_COLUMNS = new Set<SortColumn>([
  "account",
  "date",
  "payee",
  "category",
  "memo",
  "outflow",
  "inflow",
  "cleared",
]);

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

interface DeletedPeerClearedInfo {
  peerCleared?: "uncleared" | "cleared" | "reconciled";
  subPeerCleared?: Record<string, "uncleared" | "cleared" | "reconciled">;
}

function rowToRestoreSnapshot(
  tx: TransactionRowDTO,
  peerInfo?: DeletedPeerClearedInfo,
) {
  return {
    accountId: tx.accountId,
    date: tx.date,
    payeeId: tx.payeeId,
    payeeName: tx.payeeName,
    categoryId: tx.isSplit ? null : tx.categoryId,
    memo: tx.memo,
    amountMilliunits: tx.amountMilliunits,
    cleared: tx.cleared,
    ...(peerInfo?.peerCleared ? { peerCleared: peerInfo.peerCleared } : {}),
    approved: tx.approved,
    flagColor: tx.flagColor,
    isSplit: tx.isSplit,
    subTransactions: tx.isSplit
      ? tx.subTransactions.map((s) => ({
          categoryId: s.categoryId,
          payeeId: s.payeeId,
          payeeName: s.payeeName,
          memo: s.memo,
          amountMilliunits: s.amountMilliunits,
          ...(peerInfo?.subPeerCleared?.[s.id]
            ? { peerCleared: peerInfo.subPeerCleared[s.id] }
            : {}),
        }))
      : [],
  };
}

function scheduledToCreatePayload(s: ScheduledTransactionDTO) {
  return {
    accountId: s.accountId,
    nextOccurrenceDate: s.nextOccurrenceDate,
    frequency: s.frequency,
    payeeId: s.payeeId,
    payeeName: s.payeeName,
    categoryId: s.isSplit ? null : s.categoryId,
    memo: s.memo,
    amountMilliunits: s.amountMilliunits,
    flagColor: s.flagColor,
    isSplit: Boolean(s.isSplit),
    subTransactions:
      s.isSplit && s.subTransactions
        ? s.subTransactions.map((sub) => ({
            categoryId: sub.categoryId,
            payeeId: sub.payeeId,
            payeeName: sub.payeeName,
            memo: sub.memo,
            amountMilliunits: sub.amountMilliunits,
          }))
        : [],
  };
}

function csvEscape(v: string): string {
  if (v.includes(",") || v.includes('"') || v.includes("\n")) {
    return `"${v.replaceAll('"', '""')}"`;
  }
  return v;
}

export function RegisterScreen({ accountId }: { accountId?: string }) {
  const searchParams = useSearchParams();
  const {
    plan,
    accounts,
    flagLabels,
    dataVersion,
    canUndo,
    canRedo,
    undoBusy,
    pushCommand,
    undo,
    redo,
    refreshAccounts,
    bumpDataVersion,
    openEditAccount,
    openAddAccount,
    setMobileNavHidden,
  } = usePlan();
  const { confirm } = useConfirm();
  const { toast } = useToast();

  const currentAccount = accountId
    ? accounts.find((a) => a.id === accountId)
    : undefined;
  const isAllAccounts = !accountId;

  const initialSearchParam = searchParams.get("search") ?? "";
  const initialFromParam = searchParams.get("from") ?? "";
  const initialToParam = searchParams.get("to") ?? "";

  const [transactions, setTransactions] = useState<TransactionRowDTO[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [scheduled, setScheduled] = useState<ScheduledTransactionDTO[]>([]);
  const [scheduledOpen, setScheduledOpen] = useState(true);
  const [selectedScheduledId, setSelectedScheduledId] = useState<string | null>(
    null,
  );
  const [selectedScheduledIds, setSelectedScheduledIds] = useState<string[]>([]);
  const [expandedScheduledIds, setExpandedScheduledIds] = useState<string[]>([]);
  const [editingScheduledId, setEditingScheduledId] = useState<string | null>(
    null,
  );
  const [clearedBalance, setClearedBalance] = useState("0");
  const [unclearedBalance, setUnclearedBalance] = useState("0");
  const [workingBalance, setWorkingBalance] = useState("0");
  const [triageCount, setTriageCount] = useState(0);
  const [triageDismissed, setTriageDismissed] = useState(false);
  const [payees, setPayees] = useState<PayeeOptionDTO[]>([]);
  const [categories, setCategories] = useState<CategoryOptionDTO[]>([]);
  const [loading, setLoading] = useState(true);

  // FR-131: Non-blocking Live Reconciliation session state
  const [reconcileTargetBalance, setReconcileTargetBalance] = useState<
    bigint | null
  >(null);
  const [reconcileFinishing, setReconcileFinishing] = useState(false);

  // FR-140: Loan Activity inline edit & focused Update Balance dialog
  const [editingLoanTxId, setEditingLoanTxId] = useState<string | null>(null);
  const [loanEditDate, setLoanEditDate] = useState("");
  const [loanEditPayee, setLoanEditPayee] = useState("");
  const [loanEditMemo, setLoanEditMemo] = useState("");
  const [loanEditAmount, setLoanEditAmount] = useState<bigint>(0n);
  const [loanEditSaving, setLoanEditSaving] = useState(false);
  const [loanUpdateBalOpen, setLoanUpdateBalOpen] = useState(false);
  const [loanPrincipalDraft, setLoanPrincipalDraft] = useState<bigint>(0n);
  const [loanUpdatingBal, setLoanUpdatingBal] = useState(false);

  const accountOnBudgetById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.onBudget])),
    [accounts],
  );

  // Mobile & iPad Portrait (<1024px) UI state
  const [mobileSelectMode, setMobileSelectMode] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(
    Boolean(initialSearchParam),
  );
  const [mobileEditTx, setMobileEditTx] = useState<TransactionRowDTO | null>(
    null,
  );
  const [mobileEditScheduled, setMobileEditScheduled] =
    useState<ScheduledTransactionDTO | null>(null);

  useEffect(() => {
    setReconcileTargetBalance(null);
    setSelectedScheduledIds([]);
    setEditingLoanTxId(null);
    setMobileSelectMode(false);
    setMobileEditTx(null);
    setMobileEditScheduled(null);
  }, [accountId]);

  const unclearedCount = useMemo(
    () => transactions.filter((t) => t.cleared === "uncleared").length,
    [transactions],
  );

  // Filters & View Options (persisted per plan & account like YNAB)
  const registerPrefsKey = `envelo_register_filters_v1_${plan.id}_${accountId ?? "all"}`;
  const hasUrlDateOverride = Boolean(initialFromParam || initialToParam);
  const [prefsHydratedKey, setPrefsHydratedKey] = useState<string | null>(null);
  const [datePreset, setDatePreset] = useState<DatePreset>(
    hasUrlDateOverride ? "custom" : "all",
  );
  const [customFrom, setCustomFrom] = useState(initialFromParam);
  const [customTo, setCustomTo] = useState(initialToParam);
  const [showReconciled, setShowReconciled] = useState(true);
  const [showRunningBalance, setShowRunningBalance] = useState(true);
  const [showFlags, setShowFlags] = useState(true);
  const [showImages, setShowImages] = useState(false);
  const [loanTab, setLoanTab] = useState<"overview" | "activity">("overview");
  const [attachmentTxId, setAttachmentTxId] = useState<string | null>(null);
  const [search, setSearch] = useState(initialSearchParam);
  const [sortBy, setSortBy] = useState<SortColumn>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  // Hydrate saved Register view & filter settings per account (resetting to defaults if none saved)
  useEffect(() => {
    const urlFrom = searchParams.get("from") ?? "";
    const urlTo = searchParams.get("to") ?? "";
    const urlHasDates = Boolean(urlFrom || urlTo);

    let nextDatePreset: DatePreset = urlHasDates ? "custom" : "all";
    let nextCustomFrom = urlFrom;
    let nextCustomTo = urlTo;
    let nextShowReconciled = true;
    let nextShowRunningBalance = true;
    let nextShowFlags = true;
    let nextShowImages = false;
    let nextScheduledOpen = true;
    let nextSortBy: SortColumn = "date";
    let nextSortDir: "asc" | "desc" = "desc";

    try {
      const raw = window.localStorage.getItem(registerPrefsKey);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<{
          datePreset: DatePreset;
          customFrom: string;
          customTo: string;
          showReconciled: boolean;
          showRunningBalance: boolean;
          showFlags: boolean;
          showImages: boolean;
          scheduledOpen: boolean;
          sortBy: SortColumn;
          sortDir: "asc" | "desc";
        }>;
        if (!urlHasDates) {
          if (saved.datePreset && VALID_DATE_PRESETS.has(saved.datePreset)) {
            nextDatePreset = saved.datePreset;
          }
          if (typeof saved.customFrom === "string") nextCustomFrom = saved.customFrom;
          if (typeof saved.customTo === "string") nextCustomTo = saved.customTo;
        }
        if (typeof saved.showReconciled === "boolean") {
          nextShowReconciled = saved.showReconciled;
        }
        if (typeof saved.showRunningBalance === "boolean") {
          nextShowRunningBalance = saved.showRunningBalance;
        }
        if (typeof saved.showFlags === "boolean") nextShowFlags = saved.showFlags;
        if (typeof saved.showImages === "boolean") nextShowImages = saved.showImages;
        if (typeof saved.scheduledOpen === "boolean") {
          nextScheduledOpen = saved.scheduledOpen;
        }
        if (saved.sortBy && VALID_SORT_COLUMNS.has(saved.sortBy)) {
          nextSortBy = saved.sortBy;
        }
        if (saved.sortDir === "asc" || saved.sortDir === "desc") {
          nextSortDir = saved.sortDir;
        }
      }
    } catch {
      // ignore storage errors
    }

    setDatePreset(nextDatePreset);
    setCustomFrom(nextCustomFrom);
    setCustomTo(nextCustomTo);
    setShowReconciled(nextShowReconciled);
    setShowRunningBalance(nextShowRunningBalance);
    setShowFlags(nextShowFlags);
    setShowImages(nextShowImages);
    setScheduledOpen(nextScheduledOpen);
    setSortBy(nextSortBy);
    setSortDir(nextSortDir);
    setPrefsHydratedKey(registerPrefsKey);
    // Intentionally re-hydrate only when switching plan/account
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registerPrefsKey]);

  // Persist Register view & filter settings whenever the user updates them
  useEffect(() => {
    if (prefsHydratedKey !== registerPrefsKey) return;
    try {
      const existingRaw = window.localStorage.getItem(registerPrefsKey);
      const existing = existingRaw
        ? (JSON.parse(existingRaw) as Record<string, unknown>)
        : {};
      const urlHasDates = Boolean(searchParams.get("from") || searchParams.get("to"));
      window.localStorage.setItem(
        registerPrefsKey,
        JSON.stringify({
          ...existing,
          ...(urlHasDates
            ? {}
            : {
                datePreset,
                customFrom,
                customTo,
              }),
          showReconciled,
          showRunningBalance,
          showFlags,
          showImages,
          scheduledOpen,
          sortBy,
          sortDir,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }, [
    prefsHydratedKey,
    registerPrefsKey,
    datePreset,
    customFrom,
    customTo,
    showReconciled,
    showRunningBalance,
    showFlags,
    showImages,
    scheduledOpen,
    sortBy,
    sortDir,
    searchParams,
  ]);

  // Selection & Interactive states
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [lastCheckedIndex, setLastCheckedIndex] = useState<number | null>(null);
  const [addingTx, setAddingTx] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editingSplitMode, setEditingSplitMode] = useState(false);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [bulkCategorizeOpen, setBulkCategorizeOpen] = useState(false);
  const [bulkMemoOpen, setBulkMemoOpen] = useState(false);
  const [makeRepeatingOpen, setMakeRepeatingOpen] = useState(false);
  const [recordPaymentOpen, setRecordPaymentOpen] = useState(false);
  const [loanActivityOpen, setLoanActivityOpen] = useState(false);
  const [flagChordArmed, setFlagChordArmed] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Sync URL query params when navigated from Payees ("Show N Transactions") or Reflect drill-down
  useEffect(() => {
    const sp = searchParams.get("search");
    const fp = searchParams.get("from");
    const tp = searchParams.get("to");
    if (sp !== null) setSearch(sp);
    if (fp || tp) {
      setCustomFrom(fp ?? "");
      setCustomTo(tp ?? "");
      setDatePreset("custom");
    }
  }, [searchParams]);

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
          triageCount?: number;
          totalCount?: number;
        }>(`/api/plans/${plan.id}/transactions?${params.toString()}`),
        apiFetch<{ payees: PayeeOptionDTO[] }>(`/api/plans/${plan.id}/payees`),
        apiFetch<{ categories: CategoryOptionDTO[] }>(
          `/api/plans/${plan.id}/categories?includeBalances=true`,
        ),
      ]);

      setScheduled(schedRes.scheduled);
      setTransactions(txRes.transactions);
      setTotalCount(txRes.totalCount ?? txRes.transactions.length);
      setClearedBalance(txRes.clearedBalance);
      setUnclearedBalance(txRes.unclearedBalance);
      setWorkingBalance(txRes.workingBalance);
      setTriageCount(txRes.triageCount ?? 0);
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
    if (prefsHydratedKey !== registerPrefsKey) return;
    fetchData();
  }, [fetchData, dataVersion, prefsHydratedKey, registerPrefsKey]);

  const refreshCategoriesOnly = useCallback(async () => {
    const catRes = await apiFetch<{ categories: CategoryOptionDTO[] }>(
      `/api/plans/${plan.id}/categories?includeBalances=true`,
    );
    setCategories(catRes.categories);
  }, [plan.id]);

  // Linked Credit Card payment category balance (FR-095)
  const ccPaymentCategory = useMemo(() => {
    if (
      currentAccount?.accountGroup !== "credit" ||
      !currentAccount.paymentCategoryId
    ) {
      return null;
    }
    return (
      categories.find((c) => c.id === currentAccount.paymentCategoryId) ?? null
    );
  }, [currentAccount, categories]);

  const ccPaymentAvailableMilli = ccPaymentCategory?.availableMilliunits
    ? BigInt(ccPaymentCategory.availableMilliunits)
    : 0n;

  const selectedRows = useMemo(() => {
    const set = new Set(selectedIds);
    return transactions.filter((t) => set.has(t.id));
  }, [transactions, selectedIds]);

  // Apply the exact same column sort (`sortBy` + `sortDir`) to Scheduled Transactions as regular rows
  const sortedScheduled = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...scheduled].sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case "account":
          cmp = a.accountName.localeCompare(b.accountName);
          break;
        case "date":
        case "cleared":
          cmp = a.nextOccurrenceDate.localeCompare(b.nextOccurrenceDate);
          break;
        case "payee":
          cmp = (a.payeeName ?? "").localeCompare(b.payeeName ?? "");
          break;
        case "category":
          cmp = (a.categoryName ?? "").localeCompare(b.categoryName ?? "");
          break;
        case "memo":
          cmp = a.memo.localeCompare(b.memo);
          break;
        case "outflow": {
          const ao =
            BigInt(a.amountMilliunits) < 0n ? -BigInt(a.amountMilliunits) : 0n;
          const bo =
            BigInt(b.amountMilliunits) < 0n ? -BigInt(b.amountMilliunits) : 0n;
          cmp = ao < bo ? -1 : ao > bo ? 1 : 0;
          break;
        }
        case "inflow": {
          const ai =
            BigInt(a.amountMilliunits) > 0n ? BigInt(a.amountMilliunits) : 0n;
          const bi =
            BigInt(b.amountMilliunits) > 0n ? BigInt(b.amountMilliunits) : 0n;
          cmp = ai < bi ? -1 : ai > bi ? 1 : 0;
          break;
        }
      }
      if (cmp !== 0) return cmp * dir;
      const dateTie = a.nextOccurrenceDate.localeCompare(b.nextOccurrenceDate);
      if (dateTie !== 0) return dateTie * dir;
      return a.id.localeCompare(b.id);
    });
  }, [scheduled, sortBy, sortDir]);

  const selectedTotalMilli = useMemo(
    () =>
      selectedRows.reduce((sum, t) => sum + BigInt(t.amountMilliunits), 0n),
    [selectedRows],
  );

  // FR-086: Unified Bulk Action runner with Undo/Redo integration & In-App Confirm/Toast
  const runBulkAction = useCallback(
    async (
      payload: Record<string, unknown>,
      confirmReconciled = false,
    ) => {
      const action = String(payload.action);
      const targetIds = Array.isArray(payload.transactionIds)
        ? (payload.transactionIds as string[])
        : [];
      const affectedSnapshots =
        action === "approve_all"
          ? transactions.filter((t) => !t.approved)
          : transactions.filter((t) => targetIds.includes(t.id));

      try {
        const res = await apiFetch<{
          affectedCount: number;
          affectedIds?: string[];
          createdIds?: string[];
          deletedPeers?: Record<string, DeletedPeerClearedInfo>;
        }>(`/api/plans/${plan.id}/transactions/bulk`, {
          method: "POST",
          body: JSON.stringify({
            ...payload,
            ...(confirmReconciled ? { confirmReconciledEdit: true } : {}),
          }),
        });

        // Push reversible command onto PlanProvider's global Undo/Redo stack (FR-086)
        if (res.affectedCount > 0) {
          if (action === "approve" || action === "approve_all") {
            const prevItems = affectedSnapshots
              .filter((r) => !res.affectedIds || res.affectedIds.includes(r.id))
              .map((r) => ({ id: r.id, approved: r.approved }));
            if (prevItems.length > 0) {
              pushCommand({
                label: `Approve ${prevItems.length} transaction(s)`,
                undo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "restore_fields",
                      items: prevItems,
                    }),
                  });
                },
                redo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "approve",
                      transactionIds: prevItems.map((i) => i.id),
                    }),
                  });
                },
              });
            }
          } else if (action === "categorize") {
            const prevItems = affectedSnapshots
              .filter((r) => !r.isSplit)
              .map((r) => ({ id: r.id, categoryId: r.categoryId }));
            if (prevItems.length > 0) {
              pushCommand({
                label: `Categorize ${prevItems.length} transaction(s)`,
                undo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "restore_fields",
                      items: prevItems,
                    }),
                  });
                },
                redo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify(payload),
                  });
                },
              });
            }
          } else if (action === "move_account") {
            const prevItems = affectedSnapshots.map((r) => ({
              id: r.id,
              accountId: r.accountId,
            }));
            if (prevItems.length > 0) {
              pushCommand({
                label: `Move ${prevItems.length} transaction(s)`,
                undo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "restore_fields",
                      items: prevItems,
                    }),
                  });
                },
                redo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify(payload),
                  });
                },
              });
            }
          } else if (action === "toggle_cleared") {
            const prevItems = affectedSnapshots
              .filter((r) => r.cleared !== "reconciled")
              .map((r) => ({ id: r.id, cleared: r.cleared }));
            if (prevItems.length > 0) {
              pushCommand({
                label: `Toggle cleared (${prevItems.length})`,
                undo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "restore_fields",
                      items: prevItems,
                    }),
                  });
                },
                redo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "toggle_cleared",
                      transactionIds: prevItems.map((i) => i.id),
                    }),
                  });
                },
              });
            }
          } else if (action === "set_flag") {
            const prevItems = affectedSnapshots.map((r) => ({
              id: r.id,
              flagColor: r.flagColor,
            }));
            if (prevItems.length > 0) {
              pushCommand({
                label: `Flag ${prevItems.length} transaction(s)`,
                undo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "restore_fields",
                      items: prevItems,
                    }),
                  });
                },
                redo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify(payload),
                  });
                },
              });
            }
          } else if (action === "bulk_memo") {
            const prevItems = affectedSnapshots.map((r) => ({
              id: r.id,
              memo: r.memo,
            }));
            if (prevItems.length > 0) {
              pushCommand({
                label: `Edit memo (${prevItems.length})`,
                undo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "restore_fields",
                      items: prevItems,
                    }),
                  });
                },
                redo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify(payload),
                  });
                },
              });
            }
          } else if (action === "duplicate" && res.createdIds?.length) {
            let dupIds = [...res.createdIds];
            const snapshots = affectedSnapshots.map((r) => ({
              ...rowToRestoreSnapshot(r),
              cleared: "uncleared" as const,
              approved: true,
            }));
            pushCommand({
              label: `Duplicate ${dupIds.length} transaction(s)`,
              undo: async () => {
                await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                  method: "POST",
                  body: JSON.stringify({
                    action: "delete",
                    transactionIds: dupIds,
                    confirmReconciledEdit: true,
                  }),
                });
              },
              redo: async () => {
                const r = await apiFetch<{ createdIds?: string[] }>(
                  `/api/plans/${plan.id}/transactions/bulk`,
                  {
                    method: "POST",
                    body: JSON.stringify({ action: "restore", items: snapshots }),
                  },
                );
                if (r.createdIds) dupIds = r.createdIds;
              },
            });
          } else if (action === "match") {
            const keepId = res.affectedIds?.[0];
            const keepRow = affectedSnapshots.find((r) => r.id === keepId);
            const dropRow = affectedSnapshots.find((r) => r.id !== keepId);
            if (keepRow && dropRow) {
              const dropSnapshot = rowToRestoreSnapshot(dropRow);
              let currentDropId = dropRow.id;
              pushCommand({
                label: "Match transactions",
                undo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "restore_fields",
                      items: [
                        {
                          id: keepRow.id,
                          cleared: keepRow.cleared,
                          memo: keepRow.memo,
                          approved: keepRow.approved,
                          matchedTransactionId: keepRow.matchedTransactionId,
                        },
                      ],
                    }),
                  });
                  const r = await apiFetch<{ createdIds?: string[] }>(
                    `/api/plans/${plan.id}/transactions/bulk`,
                    {
                      method: "POST",
                      body: JSON.stringify({
                        action: "restore",
                        items: [dropSnapshot],
                      }),
                    },
                  );
                  if (r.createdIds?.[0]) currentDropId = r.createdIds[0];
                },
                redo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "match",
                      transactionIds: [keepRow.id, currentDropId],
                    }),
                  });
                },
              });
            }
          } else if (action === "unmatch") {
            const prevItems = affectedSnapshots
              .filter((r) => r.matchedTransactionId)
              .map((r) => ({
                id: r.id,
                matchedTransactionId: r.matchedTransactionId,
              }));
            if (prevItems.length > 0) {
              pushCommand({
                label: `Unmatch ${prevItems.length} transaction(s)`,
                undo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "restore_fields",
                      items: prevItems,
                    }),
                  });
                },
                redo: async () => {
                  await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "unmatch",
                      transactionIds: prevItems.map((i) => i.id),
                    }),
                  });
                },
              });
            }
          } else if (action === "delete" || action === "reject") {
            const removed =
              action === "reject"
                ? affectedSnapshots.filter((r) => !r.approved)
                : affectedSnapshots;
            if (removed.length > 0) {
              const snapshots = removed.map((r) =>
                rowToRestoreSnapshot(r, res.deletedPeers?.[r.id]),
              );
              let restoredIds: string[] = [];
              pushCommand({
                label:
                  action === "reject"
                    ? `Reject ${removed.length} transaction(s)`
                    : `Delete ${removed.length} transaction(s)`,
                undo: async () => {
                  const r = await apiFetch<{ createdIds?: string[] }>(
                    `/api/plans/${plan.id}/transactions/bulk`,
                    {
                      method: "POST",
                      body: JSON.stringify({
                        action: "restore",
                        items: snapshots,
                      }),
                    },
                  );
                  restoredIds = r.createdIds ?? [];
                },
                redo: async () => {
                  if (restoredIds.length > 0) {
                    await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
                      method: "POST",
                      body: JSON.stringify({
                        action: "delete",
                        transactionIds: restoredIds,
                        confirmReconciledEdit: true,
                      }),
                    });
                  }
                },
              });
              toast({
                title:
                  action === "reject"
                    ? `Rejected ${removed.length} transaction${removed.length === 1 ? "" : "s"}`
                    : `Deleted ${removed.length} transaction${removed.length === 1 ? "" : "s"}`,
                tone: "info",
                onUndo: () => undo(),
              });
            }
          }
        }

        setSelectedIds([]);
        await Promise.all([fetchData(), refreshAccounts()]);
        bumpDataVersion();
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.code === "RECONCILED_CONFIRM_REQUIRED"
        ) {
          const ok = await confirm({
            title: "Modify Reconciled Transactions?",
            description:
              "Your selection includes reconciled transactions. Proceed anyway?",
            confirmLabel: "Proceed",
            tone: "danger",
          });
          if (ok) {
            await runBulkAction(payload, true);
          }
          return;
        }
        if (err instanceof ApiError) {
          toast({ title: "Action failed", description: err.message, tone: "error" });
        }
      }
    },
    [
      plan.id,
      transactions,
      pushCommand,
      fetchData,
      refreshAccounts,
      bumpDataVersion,
      confirm,
      toast,
      undo,
    ],
  );

  const handleEnterScheduledNow = useCallback(
    async (schedId: string) => {
      const prevSched = scheduled.find((s) => s.id === schedId);
      const res = await apiFetch<{
        transactionId: string;
        nextDate: string | null;
      }>(`/api/plans/${plan.id}/scheduled/${schedId}`, {
        method: "POST",
        body: JSON.stringify({ action: "enter" }),
      });
      if (prevSched) {
        let curSchedId = prevSched.id;
        let postedTxId = res.transactionId;
        let lastNextDate = res.nextDate;
        const createPayload = scheduledToCreatePayload(prevSched);
        pushCommand({
          label: "Enter scheduled transaction",
          undo: async () => {
            await apiFetch(
              `/api/plans/${plan.id}/transactions/${postedTxId}?confirmReconciledEdit=true`,
              { method: "DELETE" },
            );
            if (lastNextDate !== null) {
              await apiFetch(`/api/plans/${plan.id}/scheduled/${curSchedId}`, {
                method: "PATCH",
                body: JSON.stringify({
                  nextOccurrenceDate: prevSched.nextOccurrenceDate,
                }),
              });
            } else {
              const recreated = await apiFetch<{ id: string }>(
                `/api/plans/${plan.id}/scheduled`,
                {
                  method: "POST",
                  body: JSON.stringify(createPayload),
                },
              );
              curSchedId = recreated.id;
            }
          },
          redo: async () => {
            const r = await apiFetch<{
              transactionId: string;
              nextDate: string | null;
            }>(`/api/plans/${plan.id}/scheduled/${curSchedId}`, {
              method: "POST",
              body: JSON.stringify({ action: "enter" }),
            });
            postedTxId = r.transactionId;
            lastNextDate = r.nextDate;
          },
        });
      }
      toast({
        title: "Scheduled transaction entered",
        tone: "success",
        onUndo: prevSched ? () => undo() : undefined,
      });
      await Promise.all([fetchData(), refreshAccounts()]);
      bumpDataVersion();
    },
    [
      plan.id,
      scheduled,
      pushCommand,
      undo,
      fetchData,
      refreshAccounts,
      bumpDataVersion,
      toast,
    ],
  );

  const handleSkipScheduled = useCallback(
    async (schedId: string) => {
      const prevSched = scheduled.find((s) => s.id === schedId);
      const res = await apiFetch<{ nextDate: string | null }>(
        `/api/plans/${plan.id}/scheduled/${schedId}`,
        {
          method: "POST",
          body: JSON.stringify({ action: "skip" }),
        },
      );
      if (prevSched) {
        let curSchedId = prevSched.id;
        let lastNextDate = res.nextDate;
        const createPayload = scheduledToCreatePayload(prevSched);
        pushCommand({
          label: "Skip scheduled transaction",
          undo: async () => {
            if (lastNextDate !== null) {
              await apiFetch(`/api/plans/${plan.id}/scheduled/${curSchedId}`, {
                method: "PATCH",
                body: JSON.stringify({
                  nextOccurrenceDate: prevSched.nextOccurrenceDate,
                }),
              });
            } else {
              const recreated = await apiFetch<{ id: string }>(
                `/api/plans/${plan.id}/scheduled`,
                {
                  method: "POST",
                  body: JSON.stringify(createPayload),
                },
              );
              curSchedId = recreated.id;
            }
          },
          redo: async () => {
            const r = await apiFetch<{ nextDate: string | null }>(
              `/api/plans/${plan.id}/scheduled/${curSchedId}`,
              {
                method: "POST",
                body: JSON.stringify({ action: "skip" }),
              },
            );
            lastNextDate = r.nextDate;
          },
        });
      }
      toast({
        title: res.nextDate
          ? `Skipped occurrence — next due ${formatDate(res.nextDate, plan.dateFormat)}`
          : "Skipped final occurrence",
        tone: "info",
        onUndo: prevSched ? () => undo() : undefined,
      });
      await fetchData();
      bumpDataVersion();
    },
    [
      plan.id,
      plan.dateFormat,
      scheduled,
      pushCommand,
      undo,
      fetchData,
      bumpDataVersion,
      toast,
    ],
  );

  const handleMakeRepeatingConfirm = async (frequency: ScheduledFrequency) => {
    const txIds = [...selectedIds];
    const res = await apiFetch<{ createdCount: number; createdIds?: string[] }>(
      `/api/plans/${plan.id}/scheduled`,
      {
        method: "POST",
        body: JSON.stringify({
          action: "make_repeating",
          transactionIds: txIds,
          frequency,
        }),
      },
    );
    let createdIds = res.createdIds ?? [];
    if (createdIds.length > 0) {
      pushCommand({
        label: `Make ${createdIds.length} transaction(s) repeating`,
        undo: async () => {
          for (const sid of createdIds) {
            await apiFetch(`/api/plans/${plan.id}/scheduled/${sid}`, {
              method: "DELETE",
            });
          }
        },
        redo: async () => {
          const r = await apiFetch<{ createdIds?: string[] }>(
            `/api/plans/${plan.id}/scheduled`,
            {
              method: "POST",
              body: JSON.stringify({
                action: "make_repeating",
                transactionIds: txIds,
                frequency,
              }),
            },
          );
          createdIds = r.createdIds ?? [];
        },
      });
    }
    setSelectedIds([]);
    toast({
      title: `Created ${res.createdCount} repeating scheduled transaction${res.createdCount === 1 ? "" : "s"}`,
      tone: "success",
      onUndo: createdIds.length > 0 ? () => undo() : undefined,
    });
    await fetchData();
    bumpDataVersion();
  };

  // FR-139: Bulk Scheduled Operations (Enter Now / Skip / Delete) with Undo/Redo
  const handleBulkEnterScheduled = async () => {
    const targets = scheduled.filter((s) => selectedScheduledIds.includes(s.id));
    if (targets.length === 0) return;
    const records: Array<{
      prev: ScheduledTransactionDTO;
      curSchedId: string;
      postedTxId: string;
      nextDate: string | null;
    }> = [];
    for (const s of targets) {
      const r = await apiFetch<{ transactionId: string; nextDate: string | null }>(
        `/api/plans/${plan.id}/scheduled/${s.id}`,
        { method: "POST", body: JSON.stringify({ action: "enter" }) },
      );
      records.push({
        prev: s,
        curSchedId: s.id,
        postedTxId: r.transactionId,
        nextDate: r.nextDate,
      });
    }
    pushCommand({
      label: `Enter ${records.length} scheduled transaction(s)`,
      undo: async () => {
        for (const rec of records) {
          await apiFetch(
            `/api/plans/${plan.id}/transactions/${rec.postedTxId}?confirmReconciledEdit=true`,
            { method: "DELETE" },
          );
          if (rec.nextDate !== null) {
            await apiFetch(`/api/plans/${plan.id}/scheduled/${rec.curSchedId}`, {
              method: "PATCH",
              body: JSON.stringify({
                nextOccurrenceDate: rec.prev.nextOccurrenceDate,
              }),
            });
          } else {
            const recreated = await apiFetch<{ id: string }>(
              `/api/plans/${plan.id}/scheduled`,
              {
                method: "POST",
                body: JSON.stringify(scheduledToCreatePayload(rec.prev)),
              },
            );
            rec.curSchedId = recreated.id;
          }
        }
      },
      redo: async () => {
        for (const rec of records) {
          const r = await apiFetch<{
            transactionId: string;
            nextDate: string | null;
          }>(`/api/plans/${plan.id}/scheduled/${rec.curSchedId}`, {
            method: "POST",
            body: JSON.stringify({ action: "enter" }),
          });
          rec.postedTxId = r.transactionId;
          rec.nextDate = r.nextDate;
        }
      },
    });
    setSelectedScheduledIds([]);
    toast({
      title: `Entered ${records.length} scheduled transaction${records.length === 1 ? "" : "s"}`,
      tone: "success",
      onUndo: () => undo(),
    });
    await Promise.all([fetchData(), refreshAccounts()]);
    bumpDataVersion();
  };

  const handleBulkSkipScheduled = async () => {
    const targets = scheduled.filter((s) => selectedScheduledIds.includes(s.id));
    if (targets.length === 0) return;
    const records: Array<{
      prev: ScheduledTransactionDTO;
      curSchedId: string;
      nextDate: string | null;
    }> = [];
    for (const s of targets) {
      const r = await apiFetch<{ nextDate: string | null }>(
        `/api/plans/${plan.id}/scheduled/${s.id}`,
        { method: "POST", body: JSON.stringify({ action: "skip" }) },
      );
      records.push({ prev: s, curSchedId: s.id, nextDate: r.nextDate });
    }
    pushCommand({
      label: `Skip ${records.length} scheduled transaction(s)`,
      undo: async () => {
        for (const rec of records) {
          if (rec.nextDate !== null) {
            await apiFetch(`/api/plans/${plan.id}/scheduled/${rec.curSchedId}`, {
              method: "PATCH",
              body: JSON.stringify({
                nextOccurrenceDate: rec.prev.nextOccurrenceDate,
              }),
            });
          } else {
            const recreated = await apiFetch<{ id: string }>(
              `/api/plans/${plan.id}/scheduled`,
              {
                method: "POST",
                body: JSON.stringify(scheduledToCreatePayload(rec.prev)),
              },
            );
            rec.curSchedId = recreated.id;
          }
        }
      },
      redo: async () => {
        for (const rec of records) {
          const r = await apiFetch<{ nextDate: string | null }>(
            `/api/plans/${plan.id}/scheduled/${rec.curSchedId}`,
            { method: "POST", body: JSON.stringify({ action: "skip" }) },
          );
          rec.nextDate = r.nextDate;
        }
      },
    });
    setSelectedScheduledIds([]);
    toast({
      title: `Skipped ${records.length} scheduled transaction${records.length === 1 ? "" : "s"}`,
      tone: "info",
      onUndo: () => undo(),
    });
    await fetchData();
    bumpDataVersion();
  };

  const handleBulkDeleteScheduled = async () => {
    const targets = scheduled.filter((s) => selectedScheduledIds.includes(s.id));
    if (targets.length === 0) return;
    const ok = await confirm({
      title: `Delete ${targets.length} Scheduled Transaction${targets.length === 1 ? "" : "s"}?`,
      description:
        "This stops future occurrences from posting automatically.",
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    const records = targets.map((s) => ({
      curId: s.id,
      payload: scheduledToCreatePayload(s),
    }));
    for (const rec of records) {
      await apiFetch(`/api/plans/${plan.id}/scheduled/${rec.curId}`, {
        method: "DELETE",
      });
    }
    pushCommand({
      label: `Delete ${records.length} scheduled transaction(s)`,
      undo: async () => {
        for (const rec of records) {
          const recreated = await apiFetch<{ id: string }>(
            `/api/plans/${plan.id}/scheduled`,
            { method: "POST", body: JSON.stringify(rec.payload) },
          );
          rec.curId = recreated.id;
        }
      },
      redo: async () => {
        for (const rec of records) {
          await apiFetch(`/api/plans/${plan.id}/scheduled/${rec.curId}`, {
            method: "DELETE",
          });
        }
      },
    });
    setSelectedScheduledIds([]);
    toast({
      title: `Deleted ${records.length} scheduled transaction${records.length === 1 ? "" : "s"}`,
      tone: "info",
      onUndo: () => undo(),
    });
    await fetchData();
    bumpDataVersion();
  };

  const handleExportSelectedCsv = () => {
    if (selectedRows.length === 0) return;
    const header = [
      "Account",
      "Date",
      "Payee",
      "Category",
      "Memo",
      "Outflow",
      "Inflow",
      "Cleared",
      "Flag",
    ];
    const lines = [header.join(",")];
    for (const tx of selectedRows) {
      const amt = BigInt(tx.amountMilliunits);
      const outStr = amt < 0n ? (Number(absBigInt(amt)) / 1000).toFixed(2) : "";
      const inStr = amt > 0n ? (Number(amt) / 1000).toFixed(2) : "";
      lines.push(
        [
          tx.accountName,
          tx.date,
          tx.payeeName ?? "",
          tx.categoryName ?? "",
          tx.memo,
          outStr,
          inStr,
          tx.cleared,
          tx.flagColor ? flagLabels[tx.flagColor] : "",
        ]
          .map(csvEscape)
          .join(","),
      );
    }
    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `envelo-transactions-${todayIsoDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast({
      title: `Exported ${selectedRows.length} transaction${selectedRows.length === 1 ? "" : "s"} to CSV`,
      tone: "success",
    });
  };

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
    overscan: 12,
  });

  // Full Register Keyboard Shortcuts (FR-017, FR-067, FR-088)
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
        setFocusedIndex(null);
        setSelectedScheduledId(null);
        setAddingTx(false);
        setEditingTxId(null);
        setEditingSplitMode(false);
        setEditingScheduledId(null);
        setBulkCategorizeOpen(false);
        return;
      }

      // Arrow Up / Down row focus & Shift+Arrow multi-select (FR-088)
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !addingTx && !editingTxId && transactions.length > 0) {
        e.preventDefault();
        const delta = e.key === "ArrowDown" ? 1 : -1;
        const cur =
          focusedIndex !== null
            ? focusedIndex
            : delta > 0
              ? -1
              : transactions.length;
        const nextIdx = Math.max(0, Math.min(transactions.length - 1, cur + delta));
        const nextTx = transactions[nextIdx];
        if (!nextTx) return;
        setFocusedIndex(nextIdx);
        rowVirtualizer.scrollToIndex(nextIdx, { align: "auto" });
        if (e.shiftKey) {
          const anchor = lastCheckedIndex ?? (focusedIndex ?? nextIdx);
          const start = Math.min(anchor, nextIdx);
          const end = Math.max(anchor, nextIdx);
          const rangeIds = transactions.slice(start, end + 1).map((t) => t.id);
          setSelectedIds(rangeIds);
          if (lastCheckedIndex === null) setLastCheckedIndex(anchor);
        } else {
          setSelectedIds([nextTx.id]);
          setLastCheckedIndex(nextIdx);
        }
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
        setEditingSplitMode(false);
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
      // FR-088: E -> Enter Now on selected (or first) scheduled tx
      if (!e.shiftKey && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === "e") {
        const targetSchedId = selectedScheduledId ?? (scheduledOpen ? scheduled[0]?.id : null);
        if (targetSchedId) {
          e.preventDefault();
          void handleEnterScheduledNow(targetSchedId);
          return;
        }
      }
      if (selectedIds.length === 0) return;

      // FR-088: S -> Open selected tx directly into Split mode
      if (!e.shiftKey && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === "s") {
        if (selectedIds.length === 1 && !addingTx && !editingTxId) {
          e.preventDefault();
          setEditingTxId(selectedIds[0]!);
          setEditingSplitMode(true);
          return;
        }
      }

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
        setBulkCategorizeOpen(true);
      } else if (e.shiftKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        setMakeRepeatingOpen(true);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        void confirm({
          title: `Delete ${selectedIds.length} transaction${selectedIds.length === 1 ? "" : "s"}?`,
          description:
            "This removes the selected transaction(s) from your register. You can undo this immediately with ⌘Z.",
          confirmLabel: "Delete",
          tone: "danger",
        }).then((ok) => {
          if (ok) {
            void runBulkAction({ action: "delete", transactionIds: selectedIds });
          }
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    currentAccount,
    accountId,
    selectedIds,
    focusedIndex,
    lastCheckedIndex,
    addingTx,
    editingTxId,
    transactions,
    scheduled,
    scheduledOpen,
    selectedScheduledId,
    flagChordArmed,
    runBulkAction,
    handleEnterScheduledNow,
    rowVirtualizer,
    confirm,
  ]);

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
      const schedBody = {
        accountId: payload.accountId,
        nextOccurrenceDate: payload.date,
        frequency: payload.frequency,
        payeeId: payload.payeeId,
        payeeName: payload.payeeName,
        categoryId: payload.categoryId,
        memo: payload.memo,
        amountMilliunits: payload.amountMilliunits,
        flagColor: payload.flagColor,
        isSplit: payload.isSplit,
        subTransactions: payload.subTransactions,
      };
      const created = await apiFetch<{ id: string }>(
        `/api/plans/${plan.id}/scheduled`,
        {
          method: "POST",
          body: JSON.stringify(schedBody),
        },
      );
      let curSchedId = created.id;
      pushCommand({
        label: "Create scheduled transaction",
        undo: async () => {
          await apiFetch(`/api/plans/${plan.id}/scheduled/${curSchedId}`, {
            method: "DELETE",
          });
        },
        redo: async () => {
          const recreated = await apiFetch<{ id: string }>(
            `/api/plans/${plan.id}/scheduled`,
            {
              method: "POST",
              body: JSON.stringify(schedBody),
            },
          );
          curSchedId = recreated.id;
        },
      });
    } else {
      const created = await apiFetch<{ id: string }>(
        `/api/plans/${plan.id}/transactions`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
      let currentId = created.id;
      pushCommand({
        label: "Create transaction",
        undo: async () => {
          await apiFetch(
            `/api/plans/${plan.id}/transactions/${currentId}?confirmReconciledEdit=true`,
            { method: "DELETE" },
          );
        },
        redo: async () => {
          const recreated = await apiFetch<{ id: string }>(
            `/api/plans/${plan.id}/transactions`,
            {
              method: "POST",
              body: JSON.stringify(payload),
            },
          );
          currentId = recreated.id;
        },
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
    const prevRow = transactions.find((t) => t.id === txId);
    try {
      await apiFetch(`/api/plans/${plan.id}/transactions/${txId}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...payload,
          confirmReconciledEdit: confirmReconciled,
        }),
      });
      if (prevRow) {
        const prevSnapshot = rowToRestoreSnapshot(prevRow);
        pushCommand({
          label: "Edit transaction",
          undo: async () => {
            await apiFetch(`/api/plans/${plan.id}/transactions/${txId}`, {
              method: "PATCH",
              body: JSON.stringify({
                ...prevSnapshot,
                confirmReconciledEdit: true,
              }),
            });
          },
          redo: async () => {
            await apiFetch(`/api/plans/${plan.id}/transactions/${txId}`, {
              method: "PATCH",
              body: JSON.stringify({
                ...payload,
                confirmReconciledEdit: true,
              }),
            });
          },
        });
      }
      setEditingTxId(null);
      setEditingSplitMode(false);
      await Promise.all([fetchData(), refreshAccounts()]);
      bumpDataVersion();
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === "RECONCILED_CONFIRM_REQUIRED"
      ) {
        const ok = await confirm({
          title: "Save Reconciled Transaction?",
          description:
            "This transaction is already Reconciled. Save changes anyway?",
          confirmLabel: "Save Anyway",
          tone: "danger",
        });
        if (ok) {
          await handleUpdateTx(txId, payload, true);
        }
        return;
      }
      throw err;
    }
  };

  const handleToggleCleared = async (tx: TransactionRowDTO) => {
    const prevCleared = tx.cleared;
    const applyToggle = async (confirmRec: boolean) => {
      const res = await apiFetch<{ cleared: "uncleared" | "cleared" | "reconciled" }>(
        `/api/plans/${plan.id}/transactions/${tx.id}/cleared`,
        {
          method: "POST",
          body: JSON.stringify(confirmRec ? { confirmReconciledEdit: true } : {}),
        },
      );
      pushCommand({
        label: "Toggle cleared status",
        undo: async () => {
          await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
            method: "POST",
            body: JSON.stringify({
              action: "restore_fields",
              items: [{ id: tx.id, cleared: prevCleared }],
            }),
          });
        },
        redo: async () => {
          await apiFetch(`/api/plans/${plan.id}/transactions/bulk`, {
            method: "POST",
            body: JSON.stringify({
              action: "restore_fields",
              items: [{ id: tx.id, cleared: res.cleared }],
            }),
          });
        },
      });
      await Promise.all([fetchData(), refreshAccounts()]);
      bumpDataVersion();
    };

    try {
      await applyToggle(false);
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === "RECONCILED_CONFIRM_REQUIRED"
      ) {
        const ok = await confirm({
          title: "Unlock Reconciled Transaction?",
          description:
            "This transaction is locked as Reconciled. Unlock and mark it uncleared?",
          confirmLabel: "Unlock",
          tone: "danger",
        });
        if (ok) {
          await applyToggle(true);
        }
      }
    }
  };

  const handleDeleteTx = async (tx: TransactionRowDTO) => {
    const ok = await confirm({
      title: "Delete Transaction?",
      description: `Delete ${tx.payeeName || "this transaction"} (${formatMoney(BigInt(tx.amountMilliunits), plan)})?`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;

    const registerUndo = (deletedPeer?: DeletedPeerClearedInfo) => {
      const snapshot = rowToRestoreSnapshot(tx, deletedPeer);
      let currentId = tx.id;
      pushCommand({
        label: "Delete transaction",
        undo: async () => {
          const r = await apiFetch<{ createdIds?: string[] }>(
            `/api/plans/${plan.id}/transactions/bulk`,
            {
              method: "POST",
              body: JSON.stringify({ action: "restore", items: [snapshot] }),
            },
          );
          if (r.createdIds?.[0]) currentId = r.createdIds[0];
        },
        redo: async () => {
          await apiFetch(
            `/api/plans/${plan.id}/transactions/${currentId}?confirmReconciledEdit=true`,
            { method: "DELETE" },
          );
        },
      });
      toast({
        title: "Transaction deleted",
        tone: "info",
        onUndo: () => undo(),
      });
    };

    try {
      const delRes = await apiFetch<{
        ok: boolean;
        deletedPeer?: DeletedPeerClearedInfo;
      }>(`/api/plans/${plan.id}/transactions/${tx.id}`, {
        method: "DELETE",
      });
      registerUndo(delRes.deletedPeer);
      await Promise.all([fetchData(), refreshAccounts()]);
      bumpDataVersion();
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === "RECONCILED_CONFIRM_REQUIRED"
      ) {
        const okRec = await confirm({
          title: "Delete Reconciled Transaction?",
          description: "This transaction is Reconciled. Delete it anyway?",
          confirmLabel: "Delete Anyway",
          tone: "danger",
        });
        if (okRec) {
          const delRes = await apiFetch<{
            ok: boolean;
            deletedPeer?: DeletedPeerClearedInfo;
          }>(
            `/api/plans/${plan.id}/transactions/${tx.id}?confirmReconciledEdit=true`,
            { method: "DELETE" },
          );
          registerUndo(delRes.deletedPeer);
          await Promise.all([fetchData(), refreshAccounts()]);
          bumpDataVersion();
        }
      }
    }
  };

  const handleUpdateScheduled = async (
    schedId: string,
    payload: TransactionDraftPayload,
  ) => {
    const prevSched = scheduled.find((s) => s.id === schedId);
    const patchBody = {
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
      isSplit: payload.isSplit,
      subTransactions: payload.subTransactions,
    };
    await apiFetch(`/api/plans/${plan.id}/scheduled/${schedId}`, {
      method: "PATCH",
      body: JSON.stringify(patchBody),
    });
    if (prevSched) {
      const prevPatch = scheduledToCreatePayload(prevSched);
      pushCommand({
        label: "Edit scheduled transaction",
        undo: async () => {
          await apiFetch(`/api/plans/${plan.id}/scheduled/${schedId}`, {
            method: "PATCH",
            body: JSON.stringify(prevPatch),
          });
        },
        redo: async () => {
          await apiFetch(`/api/plans/${plan.id}/scheduled/${schedId}`, {
            method: "PATCH",
            body: JSON.stringify(patchBody),
          });
        },
      });
    }
    setEditingScheduledId(null);
    await fetchData();
    bumpDataVersion();
  };

  const handleDeleteScheduled = async (schedId: string) => {
    const ok = await confirm({
      title: "Delete Scheduled Transaction?",
      description:
        "This stops future occurrences from posting automatically.",
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    const prevSched = scheduled.find((s) => s.id === schedId);
    await apiFetch(`/api/plans/${plan.id}/scheduled/${schedId}`, {
      method: "DELETE",
    });
    if (prevSched) {
      let curId = prevSched.id;
      const createBody = scheduledToCreatePayload(prevSched);
      pushCommand({
        label: "Delete scheduled transaction",
        undo: async () => {
          const recreated = await apiFetch<{ id: string }>(
            `/api/plans/${plan.id}/scheduled`,
            {
              method: "POST",
              body: JSON.stringify(createBody),
            },
          );
          curId = recreated.id;
        },
        redo: async () => {
          await apiFetch(`/api/plans/${plan.id}/scheduled/${curId}`, {
            method: "DELETE",
          });
        },
      });
      toast({
        title: "Scheduled transaction deleted",
        tone: "info",
        onUndo: () => undo(),
      });
    }
    if (editingScheduledId === schedId) setEditingScheduledId(null);
    setSelectedScheduledIds((prev) => prev.filter((id) => id !== schedId));
    await fetchData();
    bumpDataVersion();
  };

  // FR-131: Finish Live Reconciliation from Sticky Banner
  const handleFinishLiveReconcile = async () => {
    if (!currentAccount || reconcileTargetBalance === null) return;
    setReconcileFinishing(true);
    try {
      const diff = reconcileTargetBalance - BigInt(clearedBalance);
      await apiFetch(
        `/api/plans/${plan.id}/accounts/${currentAccount.id}/reconcile`,
        {
          method: "POST",
          body: JSON.stringify({
            actualClearedBalanceMilliunits: reconcileTargetBalance.toString(),
            createAdjustment: diff !== 0n,
          }),
        },
      );
      setReconcileTargetBalance(null);
      toast({ title: "Account reconciled", tone: "success" });
      await Promise.all([fetchData(), refreshAccounts()]);
      bumpDataVersion();
    } catch (err) {
      toast({
        title: "Reconciliation failed",
        description: err instanceof ApiError ? err.message : undefined,
        tone: "error",
      });
    } finally {
      setReconcileFinishing(false);
    }
  };

  // FR-138: Reset all active register filters
  const handleViewAllFilters = () => {
    setShowReconciled(true);
    setDatePreset("all");
    setCustomFrom("");
    setCustomTo("");
    setSearch("");
  };

  // FR-140: Inline edit for Loan Activity rows
  const startLoanActivityEdit = (tx: TransactionRowDTO) => {
    setEditingLoanTxId(tx.id);
    setLoanEditDate(tx.date);
    setLoanEditPayee(tx.payeeName ?? "");
    setLoanEditMemo(tx.memo ?? "");
    const amt = BigInt(tx.amountMilliunits);
    setLoanEditAmount(tx.isTransfer ? absBigInt(amt) : amt);
  };

  const handleSaveLoanActivityEdit = async (
    tx: TransactionRowDTO,
    confirmRec = false,
  ) => {
    setLoanEditSaving(true);
    try {
      const nextAmt = tx.isTransfer
        ? absBigInt(loanEditAmount)
        : loanEditAmount;
      await apiFetch(`/api/plans/${plan.id}/transactions/${tx.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          accountId: tx.accountId,
          date: loanEditDate,
          ...(tx.isTransfer
            ? { payeeId: tx.payeeId, payeeName: tx.payeeName }
            : { payeeName: loanEditPayee.trim() || tx.payeeName }),
          memo: loanEditMemo,
          amountMilliunits: nextAmt.toString(),
          cleared: tx.cleared,
          approved: tx.approved,
          flagColor: tx.flagColor,
          confirmReconciledEdit: confirmRec,
        }),
      });
      setEditingLoanTxId(null);
      toast({ title: "Loan activity updated", tone: "success" });
      await Promise.all([fetchData(), refreshAccounts()]);
      bumpDataVersion();
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === "RECONCILED_CONFIRM_REQUIRED"
      ) {
        const ok = await confirm({
          title: "Save Reconciled Entry?",
          description: "This entry is reconciled. Save changes anyway?",
          confirmLabel: "Save Anyway",
          tone: "danger",
        });
        if (ok) {
          await handleSaveLoanActivityEdit(tx, true);
        }
        return;
      }
      toast({
        title: "Failed to update entry",
        description: err instanceof ApiError ? err.message : undefined,
        tone: "error",
      });
    } finally {
      setLoanEditSaving(false);
    }
  };

  // FR-140: Focused Loan Update Balance submit (always stores <= 0n principal)
  const handleLoanUpdateBalanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAccount) return;
    setLoanUpdatingBal(true);
    try {
      const targetDebtMilli = -absBigInt(loanPrincipalDraft);
      await apiFetch(`/api/plans/${plan.id}/accounts/${currentAccount.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          workingBalanceMilliunits: targetDebtMilli.toString(),
        }),
      });
      setLoanUpdateBalOpen(false);
      toast({ title: "Loan balance updated", tone: "success" });
      await Promise.all([fetchData(), refreshAccounts()]);
      bumpDataVersion();
    } catch (err) {
      toast({
        title: "Failed to update loan balance",
        description: err instanceof ApiError ? err.message : undefined,
        tone: "error",
      });
    } finally {
      setLoanUpdatingBal(false);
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
    setFocusedIndex(idx);
    setLastCheckedIndex(idx);
  };

  // Month-grouped Loan Activity Log (FR-096)
  const groupedLoanActivity = useMemo(() => {
    if (currentAccount?.accountGroup !== "loan") return [];
    const byMonth = new Map<
      string,
      { payments: TransactionRowDTO[]; other: TransactionRowDTO[] }
    >();
    for (const tx of transactions) {
      const mk = tx.date.slice(0, 7);
      const entry = byMonth.get(mk) ?? { payments: [], other: [] };
      const amt = BigInt(tx.amountMilliunits);
      if (amt > 0n || tx.isTransfer) {
        entry.payments.push(tx);
      } else {
        entry.other.push(tx);
      }
      byMonth.set(mk, entry);
    }
    return Array.from(byMonth.entries()).sort((a, b) =>
      b[0].localeCompare(a[0]),
    );
  }, [currentAccount?.accountGroup, transactions]);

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

  const renderMoreMenuItems = () => (
    <>
      <DropdownMenu.Item
        onSelect={() =>
          runBulkAction({ action: "approve", transactionIds: selectedIds })
        }
        className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
      >
        <span>Approve</span>
        <span className="font-mono text-slate-400">A</span>
      </DropdownMenu.Item>
      <DropdownMenu.Item
        onSelect={() =>
          runBulkAction({ action: "reject", transactionIds: selectedIds })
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
          runBulkAction({ action: "duplicate", transactionIds: selectedIds })
        }
        className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
      >
        <span>Duplicate</span>
        <span className="font-mono text-slate-400">⇧D</span>
      </DropdownMenu.Item>
      {selectedIds.length === 2 && (
        <DropdownMenu.Item
          onSelect={() =>
            runBulkAction({ action: "match", transactionIds: selectedIds })
          }
          className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
        >
          <span>Match Selected (2)</span>
          <span className="font-mono text-slate-400">M</span>
        </DropdownMenu.Item>
      )}
      <DropdownMenu.Item
        onSelect={() =>
          runBulkAction({ action: "unmatch", transactionIds: selectedIds })
        }
        className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
      >
        <span>Unmatch</span>
        <span className="font-mono text-slate-400">⇧U</span>
      </DropdownMenu.Item>

      <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />
      <DropdownMenu.Item
        onSelect={() => setBulkCategorizeOpen(true)}
        className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
      >
        <span>Categorize...</span>
        <span className="font-mono text-slate-400">K</span>
      </DropdownMenu.Item>

      <DropdownMenu.Item
        onSelect={() => setBulkMemoOpen(true)}
        className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
      >
        <span className="inline-flex items-center gap-1.5">
          <StickyNote className="h-3.5 w-3.5 text-slate-400" />
          Memo...
        </span>
      </DropdownMenu.Item>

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
        onSelect={() => setMakeRepeatingOpen(true)}
        className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
      >
        <span>Make Repeating...</span>
        <span className="font-mono text-slate-400">⇧T</span>
      </DropdownMenu.Item>

      <DropdownMenu.Item
        onSelect={handleExportSelectedCsv}
        className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 outline-none hover:bg-slate-100"
      >
        <Download className="h-3.5 w-3.5 text-slate-400" />
        Export {selectedIds.length} Transaction
        {selectedIds.length === 1 ? "" : "s"}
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
          void confirm({
            title: `Delete ${selectedIds.length} transaction${selectedIds.length === 1 ? "" : "s"}?`,
            description:
              "Selected transactions will be removed. You can undo with ⌘Z.",
            confirmLabel: "Delete",
            tone: "danger",
          }).then((ok) => {
            if (ok) {
              void runBulkAction({
                action: "delete",
                transactionIds: selectedIds,
              });
            }
          });
        }}
        className="flex cursor-pointer justify-between rounded-lg px-2.5 py-1.5 text-red-600 outline-none hover:bg-red-50"
      >
        <span>Delete Selected</span>
        <span className="font-mono">Del</span>
      </DropdownMenu.Item>
    </>
  );

  // Hide floating bottom nav while mobile/tablet multi-select bulk bar is visible
  useEffect(() => {
    const active = mobileSelectMode && selectedIds.length > 0;
    setMobileNavHidden(active);
    return () => setMobileNavHidden(false);
  }, [mobileSelectMode, selectedIds.length, setMobileNavHidden]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-50 lg:bg-white">
      {/* iOS-Inspired Mobile & iPad Portrait Header (<1024px, mirrors IMG_1364, IMG_1365, IMG_1370) */}
      <header className="safe-pt shrink-0 border-b border-slate-200/80 bg-slate-50 px-4 pb-3 lg:hidden">
        {isAllAccounts ? (
          <>
            <div className="flex items-center justify-between gap-2">
              {mobileSelectMode ? (
                <span className="w-9" />
              ) : (
                <span className="w-9" />
              )}

              {mobileSelectMode && (
                <span className="text-base font-bold text-slate-900">
                  Spending
                </span>
              )}

              <div className="flex items-center gap-2">
                {mobileSelectMode ? (
                  <button
                    type="button"
                    aria-label="Exit selection mode"
                    onClick={() => {
                      setMobileSelectMode(false);
                      setSelectedIds([]);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-2xs"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      aria-label="Search transactions"
                      onClick={() => setMobileSearchOpen((v) => !v)}
                      className={`flex h-9 w-9 items-center justify-center rounded-full border shadow-2xs transition ${
                        mobileSearchOpen || search.trim()
                          ? "border-teal-600 bg-teal-600 text-white"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      <Search className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileSelectMode(true)}
                      className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-sm font-semibold text-slate-800 shadow-2xs active:scale-95"
                    >
                      Select
                    </button>
                    <MobileMoreMenu
                      extraItems={
                        <>
                          {accounts.length > 0 && (
                            <DropdownMenu.Item
                              onSelect={() => setImportOpen(true)}
                              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                            >
                              <FileUp className="h-4 w-4 text-slate-500" />
                              File Import
                            </DropdownMenu.Item>
                          )}
                          <DropdownMenu.Item
                            onSelect={() => setShowReconciled((v) => !v)}
                            className="flex cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                          >
                            <span>Show Reconciled</span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                              {showReconciled ? "On" : "Off"}
                            </span>
                          </DropdownMenu.Item>
                          {canUndo && (
                            <DropdownMenu.Item
                              onSelect={() => void undo()}
                              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                            >
                              <Undo2 className="h-4 w-4 text-slate-500" />
                              Undo
                            </DropdownMenu.Item>
                          )}
                        </>
                      }
                    />
                  </>
                )}
              </div>
            </div>

            {!mobileSelectMode && (
              <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-900">
                Spending
              </h1>
            )}
          </>
        ) : (
          /* Single Account Mobile/Tablet Header (mirrors IMG_1370) */
          <>
            <div className="flex items-center justify-between gap-2">
              <Link
                href={`/plans/${plan.id}/accounts/overview`}
                aria-label="Back to Accounts"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-2xs active:scale-95"
              >
                <ChevronLeft className="h-5 w-5" />
              </Link>

              <div className="min-w-0 flex-1 text-center">
                <div className="truncate text-base font-bold text-slate-900">
                  {currentAccount?.name ?? "Account"}
                </div>
                {currentAccount && (
                  <div className="truncate text-[11px] font-medium text-slate-500">
                    {ACCOUNT_TYPE_META[currentAccount.accountType].label}
                    {currentAccount.lastReconciledAt
                      ? ` • ${formatRelativeDaysAgo(currentAccount.lastReconciledAt)}`
                      : ""}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {currentAccount?.accountGroup !== "loan" &&
                  (mobileSelectMode ? (
                    <button
                      type="button"
                      aria-label="Exit selection mode"
                      onClick={() => {
                        setMobileSelectMode(false);
                        setSelectedIds([]);
                      }}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-2xs"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setMobileSelectMode(true)}
                      className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 shadow-2xs"
                    >
                      Select
                    </button>
                  ))}

                {!mobileSelectMode && (
                  <div className="inline-flex items-center rounded-full border border-slate-200 bg-white p-0.5 shadow-2xs">
                    {currentAccount?.accountGroup !== "loan" && (
                      <>
                        <button
                          type="button"
                          aria-label="Search transactions"
                          onClick={() => setMobileSearchOpen((v) => !v)}
                          className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                            mobileSearchOpen || search.trim()
                              ? "bg-teal-600 text-white"
                              : "text-slate-700"
                          }`}
                        >
                          <Search className="h-3.5 w-3.5" />
                        </button>
                        <span className="h-4 w-px bg-slate-200" />
                      </>
                    )}
                    <MobileMoreMenu
                      buttonClassName="flex h-8 w-8 items-center justify-center rounded-full text-slate-700"
                      extraItems={
                        currentAccount ? (
                          <>
                            {currentAccount.accountGroup === "loan" ? (
                              <>
                                <DropdownMenu.Item
                                  onSelect={() => {
                                    setLoanPrincipalDraft(
                                      absBigInt(
                                        BigInt(currentAccount.workingBalance),
                                      ),
                                    );
                                    setLoanUpdateBalOpen(true);
                                  }}
                                  className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                                >
                                  Update Balance
                                </DropdownMenu.Item>
                                <DropdownMenu.Item
                                  onSelect={() => setLoanActivityOpen(true)}
                                  className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-teal-700 outline-none hover:bg-teal-50"
                                >
                                  <Plus className="h-4 w-4" />
                                  Add Activity
                                </DropdownMenu.Item>
                              </>
                            ) : (
                              <>
                                <DropdownMenu.Item
                                  onSelect={() => setReconcileOpen(true)}
                                  className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-teal-700 outline-none hover:bg-teal-50"
                                >
                                  <Lock className="h-4 w-4" />
                                  Reconcile Account
                                </DropdownMenu.Item>
                                {currentAccount.accountGroup === "credit" && (
                                  <DropdownMenu.Item
                                    onSelect={() => setRecordPaymentOpen(true)}
                                    className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-emerald-700 outline-none hover:bg-emerald-50"
                                  >
                                    <CreditCard className="h-4 w-4" />
                                    Record Payment
                                  </DropdownMenu.Item>
                                )}
                                <DropdownMenu.Item
                                  onSelect={() => setImportOpen(true)}
                                  className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                                >
                                  <FileUp className="h-4 w-4 text-slate-500" />
                                  File Import
                                </DropdownMenu.Item>
                                <DropdownMenu.Item
                                  onSelect={() => setShowReconciled((v) => !v)}
                                  className="flex cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                                >
                                  <span>Show Reconciled</span>
                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                                    {showReconciled ? "On" : "Off"}
                                  </span>
                                </DropdownMenu.Item>
                              </>
                            )}
                            <DropdownMenu.Item
                              onSelect={() => void handleToggleStar()}
                              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                            >
                              <Star
                                className={`h-4 w-4 ${
                                  currentAccount.starred
                                    ? "fill-amber-400 text-amber-400"
                                    : "text-slate-500"
                                }`}
                              />
                              {currentAccount.starred
                                ? "Unstar Account"
                                : "Star Account"}
                            </DropdownMenu.Item>
                            <DropdownMenu.Item
                              onSelect={() => openEditAccount(currentAccount)}
                              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                            >
                              <Pencil className="h-4 w-4 text-slate-500" />
                              Edit Account
                            </DropdownMenu.Item>
                          </>
                        ) : undefined
                      }
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Centered Working Balance Hero (mirrors IMG_1370) */}
            <div className="mt-3 text-center">
              <div
                data-money="true"
                className={`text-2xl font-extrabold tracking-tight tabular-nums ${
                  BigInt(workingBalance) < 0n
                    ? "text-rose-700"
                    : "text-slate-900"
                }`}
              >
                {formatMoney(BigInt(workingBalance), plan)}
              </div>
              <div className="text-xs font-medium text-slate-500">
                Working Balance
              </div>
              {currentAccount?.accountGroup === "credit" &&
                currentAccount.paymentCategoryId && (
                  <div className="mt-2 flex justify-center">
                    <Link
                      href={`/plans/${plan.id}/budget/${currentMonthKey()}?categoryId=${currentAccount.paymentCategoryId}`}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                        ccPaymentAvailableMilli > 0n
                          ? "bg-emerald-100 text-emerald-800"
                          : ccPaymentAvailableMilli < 0n
                            ? "bg-rose-100 text-rose-800"
                            : "bg-slate-200 text-slate-700"
                      }`}
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      <span data-money="true" className="tabular-nums">
                        {formatMoney(ccPaymentAvailableMilli, plan)}
                      </span>
                      <span>Available for Payment</span>
                    </Link>
                  </div>
                )}
              {currentAccount?.accountGroup === "loan" && (
                <div className="mt-2.5 inline-flex rounded-full border border-slate-200 bg-white p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setLoanTab("overview")}
                    className={`rounded-full px-3.5 py-1.5 font-bold transition ${
                      loanTab === "overview"
                        ? "bg-teal-600 text-white"
                        : "text-slate-600"
                    }`}
                  >
                    Payoff Simulator
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoanTab("activity")}
                    className={`rounded-full px-3.5 py-1.5 font-bold transition ${
                      loanTab === "activity"
                        ? "bg-teal-600 text-white"
                        : "text-slate-600"
                    }`}
                  >
                    Activity ({transactions.length})
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {/* Mobile Triage Card + Show Uncleared Pill + Expandable Search (mirrors IMG_1364–IMG_1365) */}
        {currentAccount?.accountGroup !== "loan" && (
          <div className="mt-2.5 space-y-2">
            {triageCount > 0 && !triageDismissed && (
              <div className="flex items-center justify-between gap-2 rounded-full border border-slate-200/80 bg-white px-3.5 py-2 shadow-2xs">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-teal-100 px-1.5 text-xs font-bold tabular-nums text-teal-800">
                    {triageCount}
                  </span>
                  <span className="truncate text-sm font-medium text-slate-800">
                    {triageCount === 1
                      ? "New transaction"
                      : "New transactions"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSearch(search === "is:triage" ? "" : "is:triage")
                  }
                  className="shrink-0 rounded-full bg-teal-50 px-3.5 py-1 text-xs font-bold text-teal-700"
                >
                  {search === "is:triage" ? "Show All" : "Review"}
                </button>
              </div>
            )}

            {(unclearedCount > 0 || search === "is:uncleared") && (
              <button
                type="button"
                onClick={() =>
                  setSearch(search === "is:uncleared" ? "" : "is:uncleared")
                }
                className="flex w-full items-center justify-between gap-2 rounded-full bg-slate-200/75 px-4 py-2.5 text-xs font-semibold text-slate-800 transition active:scale-[0.99] dark:bg-slate-800 dark:text-slate-200"
              >
                <span className="flex items-center gap-1.5">
                  <span>
                    {search === "is:uncleared" ? "Showing" : "Show"}
                  </span>
                  <span className="rounded-md bg-slate-300/80 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-slate-900 dark:bg-slate-700 dark:text-slate-100">
                    {unclearedCount}
                  </span>
                  <span>
                    uncleared{" "}
                    {unclearedCount === 1 ? "transaction" : "transactions"}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 text-slate-500" />
              </button>
            )}

            {(mobileSearchOpen || search.trim().length > 0) && (
              <div className="pt-0.5">
                <RegisterSearchBar
                  value={search}
                  onChange={setSearch}
                  payees={payees}
                  categories={categories}
                  accounts={accounts}
                  flagLabels={flagLabels}
                  inputRef={searchInputRef}
                />
              </div>
            )}
          </div>
        )}
      </header>

      {/* Desktop & iPad Landscape Account Header (lg+) */}
      <header className="safe-pt-cozy hidden border-b border-slate-200 bg-white px-5 pb-3.5 lg:block">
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

          <div className="flex flex-wrap items-center gap-2.5">
            {currentAccount?.accountGroup === "loan" ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setLoanPrincipalDraft(
                      absBigInt(BigInt(currentAccount.workingBalance)),
                    );
                    setLoanUpdateBalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50"
                >
                  Update Balance
                </button>
                <button
                  type="button"
                  onClick={() => setLoanActivityOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-teal-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Activity
                </button>
              </>
            ) : (
              <>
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
              </>
            )}
          </div>
        </div>

        {/* Balance Equation Bar + CC Payment Pill (FR-095) + Selected Total (FR-099) */}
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

          {/* FR-095: Credit Card Payment Available Pill */}
          {currentAccount?.accountGroup === "credit" &&
            currentAccount.paymentCategoryId && (
              <Link
                href={`/plans/${plan.id}/budget/${currentMonthKey()}?categoryId=${currentAccount.paymentCategoryId}`}
                title="Jump to Credit Card Payment category in Plan"
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold transition hover:opacity-90 ${
                  ccPaymentAvailableMilli > 0n
                    ? "bg-emerald-100 text-emerald-800"
                    : ccPaymentAvailableMilli < 0n
                      ? "bg-rose-100 text-rose-800"
                      : "bg-slate-100 text-slate-600"
                }`}
              >
                <CreditCard className="h-3.5 w-3.5" />
                <span data-money="true" className="tabular-nums">
                  {formatMoney(ccPaymentAvailableMilli, plan)}
                </span>
                <span>Payment</span>
              </Link>
            )}

          {/* FR-099: Selected Total */}
          {selectedIds.length > 0 && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-800 ring-1 ring-teal-200">
              <span>Selected Total ({selectedIds.length}):</span>
              <span data-money="true" className="tabular-nums">
                {formatMoney(selectedTotalMilli, plan)}
              </span>
            </div>
          )}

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

      {/* FR-099: Dismissible Register Triage Banner (desktop lg+) */}
      {triageCount > 0 &&
        !triageDismissed &&
        currentAccount?.accountGroup !== "loan" && (
          <div className="hidden items-center justify-between gap-3 border-b border-blue-200 bg-blue-50 px-5 py-2 text-xs text-blue-900 lg:flex">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-blue-600" />
              <span className="font-medium">
                <strong>{triageCount}</strong> new transaction
                {triageCount === 1 ? "" : "s"} to approve or categorize.
              </span>
              <button
                type="button"
                onClick={() => setSearch("is:triage")}
                className="rounded-md bg-blue-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700"
              >
                View
              </button>
            </div>
            <button
              type="button"
              aria-label="Dismiss triage banner"
              onClick={() => setTriageDismissed(true)}
              className="rounded p-0.5 text-blue-500 hover:bg-blue-100 hover:text-blue-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

      {currentAccount?.accountGroup === "loan" && loanTab === "overview" ? (
        <LoanPayoffView
          plan={plan}
          account={currentAccount}
          categories={categories}
          onRecordPayment={() => setRecordPaymentOpen(true)}
          onAddActivity={() => setLoanActivityOpen(true)}
          onAccountUpdated={async () => {
            await Promise.all([refreshAccounts(), fetchData()]);
            bumpDataVersion();
          }}
        />
      ) : currentAccount?.accountGroup === "loan" && loanTab === "activity" ? (
        /* FR-096: Month-grouped Loan Activity Log (Payments vs Other Activity) */
        <div className="flex-1 overflow-y-auto bg-slate-50/60 p-4 sm:p-6">
          <div className="mx-auto max-w-4xl space-y-4 pb-16">
            {groupedLoanActivity.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white py-14 text-center text-sm text-slate-500">
                No loan activity recorded yet. Click{" "}
                <strong>Add Activity</strong> to record a payment, interest
                charge, or fee.
              </div>
            ) : (
              groupedLoanActivity.map(([monthKey, bucket]) => {
                const paySum = bucket.payments.reduce(
                  (s, t) => s + BigInt(t.amountMilliunits),
                  0n,
                );
                const otherSum = bucket.other.reduce(
                  (s, t) => s + BigInt(t.amountMilliunits),
                  0n,
                );
                return (
                  <div
                    key={monthKey}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs"
                  >
                    <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                      <span className="text-sm font-bold text-slate-900">
                        {formatMonthShort(monthKey)}
                      </span>
                      <div className="flex items-center gap-4 text-xs">
                        <span className="text-slate-500">
                          Payments:{" "}
                          <strong
                            data-money="true"
                            className="tabular-nums text-emerald-700"
                          >
                            {formatMoney(paySum, plan)}
                          </strong>
                        </span>
                        <span className="text-slate-500">
                          Other:{" "}
                          <strong
                            data-money="true"
                            className="tabular-nums text-slate-800"
                          >
                            {formatMoney(otherSum, plan)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {bucket.payments.length > 0 && (
                      <div className="border-b border-slate-100">
                        <div className="bg-emerald-50/40 px-4 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                          Payments ({bucket.payments.length})
                        </div>
                        <div className="divide-y divide-slate-100">
                          {bucket.payments.map((tx) =>
                            editingLoanTxId === tx.id ? (
                              <form
                                key={tx.id}
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void handleSaveLoanActivityEdit(tx);
                                }}
                                className="flex flex-wrap items-center gap-2 bg-teal-50/50 px-4 py-2.5 text-xs"
                              >
                                <input
                                  type="date"
                                  value={loanEditDate}
                                  onChange={(e) => setLoanEditDate(e.target.value)}
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                                />
                                <span className="font-semibold text-slate-700">
                                  {tx.payeeName || "Loan Payment"}
                                </span>
                                <input
                                  type="text"
                                  value={loanEditMemo}
                                  onChange={(e) => setLoanEditMemo(e.target.value)}
                                  placeholder="Memo..."
                                  className="min-w-[140px] flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                                />
                                <MoneyInput
                                  valueMilliunits={loanEditAmount}
                                  formatSettings={plan}
                                  onCommit={(v) => setLoanEditAmount(absBigInt(v))}
                                  onLiveChange={(v) =>
                                    setLoanEditAmount(absBigInt(v))
                                  }
                                  ariaLabel="Payment amount"
                                  className="w-28 rounded-md border border-slate-300 bg-white px-2 py-1 text-right text-xs font-semibold tabular-nums"
                                />
                                <button
                                  type="submit"
                                  disabled={loanEditSaving}
                                  className="rounded-md bg-teal-600 px-2.5 py-1 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingLoanTxId(null)}
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-600 hover:bg-slate-50"
                                >
                                  Cancel
                                </button>
                              </form>
                            ) : (
                              <div
                                key={tx.id}
                                className="flex items-center justify-between gap-3 px-4 py-2 text-xs hover:bg-slate-50"
                              >
                                <div className="flex items-center gap-3">
                                  <span className="tabular-nums text-slate-500">
                                    {formatDate(tx.date, plan.dateFormat)}
                                  </span>
                                  <span className="font-semibold text-slate-900">
                                    {tx.payeeName || "Loan Payment"}
                                  </span>
                                  {tx.memo && (
                                    <span className="text-slate-400">
                                      • {tx.memo}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <span
                                    data-money="true"
                                    className="font-bold tabular-nums text-emerald-700"
                                  >
                                    {formatMoney(BigInt(tx.amountMilliunits), plan)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => startLoanActivityEdit(tx)}
                                    title="Edit entry"
                                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTx(tx)}
                                    title="Delete entry"
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            ),
                          )}
                        </div>
                      </div>
                    )}

                    {bucket.other.length > 0 && (
                      <div>
                        <div className="bg-slate-50 px-4 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Other Activity ({bucket.other.length})
                        </div>
                        <div className="divide-y divide-slate-100">
                          {bucket.other.map((tx) =>
                            editingLoanTxId === tx.id ? (
                              <form
                                key={tx.id}
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void handleSaveLoanActivityEdit(tx);
                                }}
                                className="flex flex-wrap items-center gap-2 bg-teal-50/50 px-4 py-2.5 text-xs"
                              >
                                <input
                                  type="date"
                                  value={loanEditDate}
                                  onChange={(e) => setLoanEditDate(e.target.value)}
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                                />
                                <input
                                  type="text"
                                  value={loanEditPayee}
                                  onChange={(e) => setLoanEditPayee(e.target.value)}
                                  placeholder="Payee (e.g. Interest)"
                                  className="w-36 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                                />
                                <input
                                  type="text"
                                  value={loanEditMemo}
                                  onChange={(e) => setLoanEditMemo(e.target.value)}
                                  placeholder="Memo..."
                                  className="min-w-[120px] flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                                />
                                <MoneyInput
                                  valueMilliunits={loanEditAmount}
                                  formatSettings={plan}
                                  onCommit={setLoanEditAmount}
                                  onLiveChange={setLoanEditAmount}
                                  ariaLabel="Activity amount"
                                  className="w-28 rounded-md border border-slate-300 bg-white px-2 py-1 text-right text-xs font-semibold tabular-nums"
                                />
                                <button
                                  type="submit"
                                  disabled={loanEditSaving}
                                  className="rounded-md bg-teal-600 px-2.5 py-1 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingLoanTxId(null)}
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-600 hover:bg-slate-50"
                                >
                                  Cancel
                                </button>
                              </form>
                            ) : (
                              <div
                                key={tx.id}
                                className="flex items-center justify-between gap-3 px-4 py-2 text-xs hover:bg-slate-50"
                              >
                                <div className="flex items-center gap-3">
                                  <span className="tabular-nums text-slate-500">
                                    {formatDate(tx.date, plan.dateFormat)}
                                  </span>
                                  <span className="font-semibold text-slate-900">
                                    {tx.payeeName || "Adjustment"}
                                  </span>
                                  {tx.memo && (
                                    <span className="text-slate-400">
                                      • {tx.memo}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <span
                                    data-money="true"
                                    className="font-bold tabular-nums text-rose-700"
                                  >
                                    {formatMoney(BigInt(tx.amountMilliunits), plan)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => startLoanActivityEdit(tx)}
                                    title="Edit entry"
                                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTx(tx)}
                                    title="Delete entry"
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            ),
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Register Toolbar (desktop lg+) */}
          <div className="hidden flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2 lg:flex">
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
                      setEditingSplitMode(false);
                      setAddingTx(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-teal-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Transaction
                  </button>

                  {/* FR-095: Record Payment button on Credit Card / Line of Credit registers */}
                  {currentAccount?.accountGroup === "credit" && (
                    <button
                      type="button"
                      onClick={() => setRecordPaymentOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      Record Payment
                    </button>
                  )}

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

              {/* Bulk Edit Dropdown (FR-067, FR-100) */}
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
                    {renderMoreMenuItems()}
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

            {/* FR-098: Structured Search & Filter Chips */}
            <RegisterSearchBar
              value={search}
              onChange={setSearch}
              payees={payees}
              categories={categories}
              accounts={accounts}
              flagLabels={flagLabels}
              inputRef={searchInputRef}
            />
          </div>

          {/* FR-131: Non-Blocking Sticky Live Reconciliation Banner */}
          {currentAccount && reconcileTargetBalance !== null && (() => {
            const cleared = BigInt(clearedBalance);
            const diff = reconcileTargetBalance - cleared;
            const isMatched = diff === 0n;
            const absDiff = absBigInt(diff);
            return (
              <div
                role="status"
                aria-live="polite"
                className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-2.5 text-xs ${
                  isMatched
                    ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                    : "border-amber-200 bg-amber-50 text-amber-950"
                }`}
              >
                <div className="flex items-center gap-2">
                  {isMatched ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <Lock className="h-4 w-4 shrink-0 text-amber-600" />
                  )}
                  <span className="font-medium">
                    {isMatched ? (
                      "This account's cleared balance in Envelo is the same as your actual account."
                    ) : cleared > reconcileTargetBalance ? (
                      <>
                        This account&apos;s cleared balance in Envelo is{" "}
                        <strong data-money="true" className="tabular-nums">
                          {formatMoney(absDiff, plan)}
                        </strong>{" "}
                        higher than your actual account.
                      </>
                    ) : (
                      <>
                        This account&apos;s cleared balance in Envelo is{" "}
                        <strong data-money="true" className="tabular-nums">
                          {formatMoney(absDiff, plan)}
                        </strong>{" "}
                        lower than your actual account.
                      </>
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={reconcileFinishing}
                    onClick={() => setReconcileTargetBalance(null)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={reconcileFinishing}
                    onClick={handleFinishLiveReconcile}
                    className={`rounded-lg px-3.5 py-1 font-semibold text-white transition disabled:opacity-50 ${
                      isMatched
                        ? "bg-emerald-600 hover:bg-emerald-700"
                        : "bg-teal-600 hover:bg-teal-700"
                    }`}
                  >
                    {reconcileFinishing
                      ? "Reconciling..."
                      : isMatched
                        ? "Finish Reconciliation"
                        : "Create Adjustment & Finish"}
                  </button>
                </div>
              </div>
            );
          })()}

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
              onCategoryCreated={refreshCategoriesOnly}
              onSave={handleCreateTx}
              onCancel={() => setAddingTx(false)}
            />
          )}

          {/* Collapsible Scheduled Transactions Drawer (desktop lg+; mobile renders inside MobileTransactionList) */}
          {scheduled.length > 0 && (
            <div className="hidden border-b border-slate-200 bg-blue-50/40 lg:block">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs font-bold text-blue-900">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    aria-label="Select all scheduled transactions"
                    checked={
                      scheduled.length > 0 &&
                      scheduled.every((s) => selectedScheduledIds.includes(s.id))
                    }
                    onChange={(e) =>
                      setSelectedScheduledIds(
                        e.target.checked ? scheduled.map((s) => s.id) : [],
                      )
                    }
                    className="h-3.5 w-3.5 rounded border-blue-300 text-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => setScheduledOpen((v) => !v)}
                    className="flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-blue-100/70"
                  >
                    {scheduledOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    <CalendarClock className="h-3.5 w-3.5 text-blue-600" />
                    Scheduled Transactions ({scheduled.length})
                  </button>
                </div>

                {selectedScheduledIds.length > 0 && (
                  <div className="flex items-center gap-1.5 font-semibold">
                    <span className="text-[11px] text-blue-700">
                      {selectedScheduledIds.length} selected
                    </span>
                    <button
                      type="button"
                      onClick={handleBulkEnterScheduled}
                      className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-white px-2 py-0.5 text-[11px] text-blue-700 hover:bg-blue-50"
                    >
                      <Play className="h-3 w-3" />
                      Enter Now
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkSkipScheduled}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-50"
                    >
                      <SkipForward className="h-3 w-3" />
                      Skip
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkDeleteScheduled}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2 py-0.5 text-[11px] text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete
                    </button>
                  </div>
                )}
              </div>

              {scheduledOpen && (
                <div className="divide-y divide-blue-100 border-t border-blue-100">
                  {sortedScheduled.map((s) => {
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
                          onCategoryCreated={refreshCategoriesOnly}
                          onSave={(payload) =>
                            handleUpdateScheduled(s.id, payload)
                          }
                          onCancel={() => setEditingScheduledId(null)}
                        />
                      );
                    }

                    const amt = BigInt(s.amountMilliunits);
                    const isSchedSelected =
                      selectedScheduledId === s.id ||
                      selectedScheduledIds.includes(s.id);
                    const hasSplitRows = Boolean(
                      s.isSplit && s.subTransactions && s.subTransactions.length > 0,
                    );
                    const isSchedExpanded = expandedScheduledIds.includes(s.id);
                    return (
                      <div key={s.id}>
                        <div
                          onClick={() => setSelectedScheduledId(s.id)}
                          onDoubleClick={() => {
                            setAddingTx(false);
                            setEditingTxId(null);
                            setEditingScheduledId(s.id);
                          }}
                          className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-2 text-xs text-slate-700 transition ${
                            isSchedSelected
                              ? "bg-blue-100/70"
                              : "hover:bg-blue-50/80"
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-2.5">
                            <input
                              type="checkbox"
                              aria-label={`Select scheduled ${s.payeeName || "transaction"}`}
                              checked={selectedScheduledIds.includes(s.id)}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setSelectedScheduledIds((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, s.id]))
                                    : prev.filter((id) => id !== s.id),
                                )
                              }
                              className="h-3.5 w-3.5 rounded border-blue-300 text-teal-600"
                            />
                            {hasSplitRows && (
                              <button
                                type="button"
                                aria-label="Toggle scheduled split details"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedScheduledIds((prev) =>
                                    prev.includes(s.id)
                                      ? prev.filter((id) => id !== s.id)
                                      : [...prev, s.id],
                                  );
                                }}
                                className="rounded p-0.5 text-blue-600 hover:bg-blue-100"
                              >
                                {isSchedExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                            {s.flagColor && (
                              <Flag
                                className={`h-3.5 w-3.5 fill-current ${FLAG_COLOR_STYLES[s.flagColor].text}`}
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
                              {s.isSplit
                                ? `Split (${s.subTransactions?.length ?? 0})`
                                : s.categoryName || "Uncategorized"}
                            </span>
                            {s.memo && (
                              <span className="text-slate-400">• {s.memo}</span>
                            )}
                          </div>

                          <div
                            className="flex items-center gap-2"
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
                              onClick={() => handleSkipScheduled(s.id)}
                              title="Skip this occurrence"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <SkipForward className="h-3 w-3" />
                              Skip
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

                        {hasSplitRows && isSchedExpanded && (
                          <div className="divide-y divide-blue-100/70 border-t border-blue-100/70 bg-white/70 pl-12 pr-6 text-[11px] text-slate-600">
                            {s.subTransactions!.map((sub) => {
                              const subAmt = BigInt(sub.amountMilliunits);
                              return (
                                <div
                                  key={sub.id}
                                  className="flex items-center justify-between gap-3 py-1.5"
                                >
                                  <div className="flex items-center gap-2 truncate">
                                    <span className="text-slate-400">↳</span>
                                    {sub.payeeName && (
                                      <span className="font-medium text-slate-800">
                                        {sub.payeeName}
                                      </span>
                                    )}
                                    <span className="text-slate-700">
                                      {sub.categoryName || "Uncategorized"}
                                    </span>
                                    {sub.memo && (
                                      <span className="truncate text-slate-400">
                                        • {sub.memo}
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    data-money="true"
                                    className={`shrink-0 font-semibold tabular-nums ${
                                      subAmt >= 0n
                                        ? "text-emerald-700"
                                        : "text-slate-800"
                                    }`}
                                  >
                                    {formatMoney(subAmt, plan)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Mobile & iPad Portrait Date-Grouped Transaction Cards (<1024px) */}
          <MobileTransactionList
            plan={plan}
            transactions={transactions}
            scheduled={sortedScheduled}
            scheduledOpen={scheduledOpen}
            isAllAccounts={isAllAccounts}
            accountOnBudgetById={accountOnBudgetById}
            flagLabels={flagLabels}
            loading={loading}
            totalCount={totalCount}
            hasActiveFilters={
              !showReconciled ||
              datePreset !== "all" ||
              Boolean(search.trim())
            }
            selectMode={mobileSelectMode}
            selectedIds={selectedIds}
            selectedTotalMilli={selectedTotalMilli}
            onToggleScheduledOpen={() => setScheduledOpen((v) => !v)}
            onEnterScheduledNow={(id) => void handleEnterScheduledNow(id)}
            onSkipScheduled={(id) => void handleSkipScheduled(id)}
            onEditScheduled={(s) => setMobileEditScheduled(s)}
            onDeleteScheduled={(id) => void handleDeleteScheduled(id)}
            onToggleSelect={(id) => {
              setSelectedIds((prev) =>
                prev.includes(id)
                  ? prev.filter((x) => x !== id)
                  : [...prev, id],
              );
            }}
            onTapTransaction={(tx) => setMobileEditTx(tx)}
            onToggleCleared={(tx) => void handleToggleCleared(tx)}
            onOpenAttachments={(txId) => setAttachmentTxId(txId)}
            onViewAllFilters={handleViewAllFilters}
            onBulkCategorize={() => setBulkCategorizeOpen(true)}
            onBulkClear={() =>
              void runBulkAction({
                action: "clear",
                transactionIds: selectedIds,
              })
            }
            onBulkUnclear={() =>
              void runBulkAction({
                action: "unclear",
                transactionIds: selectedIds,
              })
            }
            onBulkApprove={() =>
              void runBulkAction({
                action: "approve",
                transactionIds: selectedIds,
              })
            }
            onBulkDuplicate={() =>
              void runBulkAction({
                action: "duplicate",
                transactionIds: selectedIds,
              })
            }
            onBulkDelete={() => {
              void confirm({
                title: `Delete ${selectedIds.length} transaction(s)?`,
                description:
                  "This removes the selected transactions and recalculates balances. You can Undo afterward.",
                confirmLabel: "Delete",
                tone: "danger",
              }).then((ok) => {
                if (ok) {
                  void runBulkAction({
                    action: "delete",
                    transactionIds: selectedIds,
                  });
                }
              });
            }}
            onBulkFlag={(color) =>
              void runBulkAction({
                action: "flag",
                transactionIds: selectedIds,
                flagColor: color,
              })
            }
          />

          {/* Desktop & iPad Landscape Table (lg+) with horizontal scroll safety net */}
          <div className="hidden min-h-0 flex-1 flex-col overflow-x-auto lg:flex">
            <div className="flex min-h-0 min-w-[900px] flex-1 flex-col">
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
                  setSelectedIds(
                    allChecked ? [] : transactions.map((t) => t.id),
                  )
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
          <div ref={scrollContainerRef} className="flex-1 overflow-y-auto pb-20">
            {loading && transactions.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Loading transactions...
              </div>
            ) : transactions.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-500">
                {!showReconciled ||
                datePreset !== "all" ||
                Boolean(search.trim()) ? (
                  <div className="flex flex-col items-center gap-3">
                    <span>
                      Some transactions are hidden by filters
                      {totalCount > 0 ? ` (${totalCount} total)` : ""}.
                    </span>
                    <button
                      type="button"
                      onClick={handleViewAllFilters}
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
                  const isSelected = selectedIds.includes(tx.id);
                  const isFocused = focusedIndex === vRow.index;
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
                          initialSplitMode={editingSplitMode}
                          onCategoryCreated={refreshCategoriesOnly}
                          onSave={(payload) => handleUpdateTx(tx.id, payload)}
                          onCancel={() => {
                            setEditingTxId(null);
                            setEditingSplitMode(false);
                          }}
                        />
                      ) : (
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
                            onClick={(e) => {
                              if (e.shiftKey) {
                                e.preventDefault();
                                handleCheckRow(vRow.index, tx.id, true);
                                return;
                              }
                              if (e.metaKey || e.ctrlKey) {
                                e.preventDefault();
                                handleCheckRow(vRow.index, tx.id, false);
                                return;
                              }
                              setFocusedIndex(vRow.index);
                              setLastCheckedIndex(vRow.index);
                              setAddingTx(false);
                              setEditingSplitMode(false);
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
                                  handleCheckRow(
                                    vRow.index,
                                    tx.id,
                                    e.shiftKey,
                                  );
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
                              ) : (() => {
                                const isBothOnBudgetTransfer = Boolean(
                                  tx.isTransfer &&
                                    tx.accountOnBudget &&
                                    tx.transferAccountId &&
                                    accountOnBudgetById.get(
                                      tx.transferAccountId,
                                    ),
                                );
                                const isCreditSystem = isSystemCreditBalanceRow(
                                  tx.accountGroup,
                                  tx.payeeName,
                                );
                                const notNeeded =
                                  !tx.accountOnBudget ||
                                  isBothOnBudgetTransfer ||
                                  isCreditSystem;
                                return notNeeded ? (
                                  <span className="italic text-slate-400">
                                    Category not needed
                                  </span>
                                ) : (
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                                    Needs Category
                                  </span>
                                );
                              })()}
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
                                {tx.attachments.length > 0 &&
                                  tx.attachments.length}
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
                                    {!isAllAccounts && showRunningBalance && (
                                      <div />
                                    )}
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

            {/* FR-138: "Hidden by Filters" Footer with one-click View All */}
            {transactions.length > 0 &&
              (!showReconciled ||
                datePreset !== "all" ||
                Boolean(search.trim()) ||
                totalCount > transactions.length) && (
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
                    onClick={handleViewAllFilters}
                    className="rounded-md border border-teal-300 bg-white px-2.5 py-1 font-semibold text-teal-700 transition hover:bg-teal-50"
                  >
                    View All
                  </button>
                </div>
              )}
          </div>
            </div>
          </div>
        </>
      )}

      {/* FR-099: Sticky Floating Bottom Action Bar when >= 1 transaction checked (desktop lg+) */}
      {selectedIds.length > 0 && (
        <div
          role="region"
          aria-label="Bulk transaction actions"
          className="fixed bottom-5 left-1/2 z-40 hidden -translate-x-1/2 flex-wrap items-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white shadow-2xl lg:flex"
        >
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            title="Clear selection (Esc)"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
            <span className="font-semibold">{selectedIds.length}</span>
          </button>

          <span className="h-4 w-px bg-slate-700" />

          <button
            type="button"
            onClick={() =>
              runBulkAction({ action: "approve", transactionIds: selectedIds })
            }
            className="rounded-lg bg-teal-600 px-2.5 py-1 font-semibold text-white hover:bg-teal-500"
          >
            Approve <span className="ml-1 font-mono text-[10px] opacity-75">A</span>
          </button>

          <button
            type="button"
            onClick={() =>
              runBulkAction({ action: "reject", transactionIds: selectedIds })
            }
            className="rounded-lg bg-slate-800 px-2.5 py-1 font-semibold text-slate-100 hover:bg-slate-700"
          >
            Reject <span className="ml-1 font-mono text-[10px] opacity-75">⇧R</span>
          </button>

          <button
            type="button"
            onClick={() => setBulkCategorizeOpen(true)}
            className="rounded-lg bg-slate-800 px-2.5 py-1 font-semibold text-slate-100 hover:bg-slate-700"
          >
            Categorize{" "}
            <span className="ml-1 font-mono text-[10px] opacity-75">K</span>
          </button>

          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 font-semibold text-slate-100 hover:bg-slate-700"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
                More
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                side="top"
                sideOffset={8}
                align="end"
                className="z-50 w-56 rounded-xl border border-slate-200 bg-white p-1.5 text-xs text-slate-900 shadow-xl"
              >
                {renderMoreMenuItems()}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      )}

      {/* Bulk Categorize Modal (FR-101, FR-087) */}
      {bulkCategorizeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Categorize {selectedIds.length} Transaction
                {selectedIds.length === 1 ? "" : "s"}
              </h3>
              <button
                type="button"
                onClick={() => setBulkCategorizeOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <CategoryCombobox
              plan={plan}
              categories={categories}
              value=""
              onChange={(catId) => {
                setBulkCategorizeOpen(false);
                void runBulkAction({
                  action: "categorize",
                  transactionIds: selectedIds,
                  categoryId: catId || null,
                });
              }}
              onCategoryCreated={refreshCategoriesOnly}
              placeholder="Choose category (or Uncategorized)..."
            />
          </div>
        </div>
      )}

      {/* Bulk Memo Modal (FR-100) */}
      <BulkMemoModal
        open={bulkMemoOpen}
        onOpenChange={setBulkMemoOpen}
        selectedCount={selectedIds.length}
        onApply={async (mode, text) => {
          await runBulkAction({
            action: "bulk_memo",
            transactionIds: selectedIds,
            mode,
            text,
          });
        }}
      />

      {/* Bulk Make Repeating Modal (FR-103) */}
      <MakeRepeatingModal
        open={makeRepeatingOpen}
        onOpenChange={setMakeRepeatingOpen}
        selectedCount={selectedIds.length}
        onConfirm={handleMakeRepeatingConfirm}
      />

      {/* Record Payment Modal (FR-095, FR-096) */}
      {currentAccount &&
        (currentAccount.accountGroup === "credit" ||
          currentAccount.accountGroup === "loan") && (
          <RecordPaymentModal
            open={recordPaymentOpen}
            onOpenChange={setRecordPaymentOpen}
            plan={plan}
            accounts={accounts}
            targetAccount={currentAccount}
            suggestedAmountMilliunits={
              currentAccount.accountGroup === "credit"
                ? ccPaymentAvailableMilli > 0n
                  ? ccPaymentAvailableMilli
                  : absBigInt(BigInt(workingBalance))
                : currentAccount.minimumPaymentMilliunits
                  ? BigInt(currentAccount.minimumPaymentMilliunits) +
                    BigInt(currentAccount.escrowMilliunits ?? "0")
                  : absBigInt(BigInt(workingBalance))
            }
            categoryIdForLoan={currentAccount.pairedCategoryId ?? null}
            onRecorded={async (
              createdTxId: string,
              payload: RecordPaymentPayload,
            ) => {
              let currentTxId = createdTxId;
              pushCommand({
                label: `Record payment to ${currentAccount.name}`,
                undo: async () => {
                  await apiFetch(
                    `/api/plans/${plan.id}/transactions/${currentTxId}?confirmReconciledEdit=true`,
                    { method: "DELETE" },
                  );
                },
                redo: async () => {
                  const recreated = await apiFetch<{ id: string }>(
                    `/api/plans/${plan.id}/transactions`,
                    {
                      method: "POST",
                      body: JSON.stringify(payload),
                    },
                  );
                  currentTxId = recreated.id;
                },
              });
              toast({
                title: `Payment recorded for ${currentAccount.name}`,
                tone: "success",
                onUndo: () => undo(),
              });
              await Promise.all([fetchData(), refreshAccounts()]);
              bumpDataVersion();
            }}
          />
        )}

      {/* Loan Add Activity Modal (FR-096) */}
      {currentAccount?.accountGroup === "loan" && (
        <LoanActivityModal
          open={loanActivityOpen}
          onOpenChange={setLoanActivityOpen}
          plan={plan}
          accounts={accounts}
          loanAccount={currentAccount}
          onCreated={async () => {
            toast({ title: "Loan activity added", tone: "success" });
            await Promise.all([fetchData(), refreshAccounts()]);
            bumpDataVersion();
          }}
        />
      )}

      {/* Reconcile Modal (FR-131) */}
      {currentAccount && (
        <ReconcileModal
          open={reconcileOpen}
          onOpenChange={setReconcileOpen}
          plan={plan}
          account={currentAccount}
          clearedBalance={BigInt(clearedBalance)}
          onReconciled={async () => {
            setReconcileTargetBalance(null);
            toast({ title: "Account reconciled", tone: "success" });
            await Promise.all([fetchData(), refreshAccounts()]);
            bumpDataVersion();
          }}
          onStartLiveReconcile={(targetBal) => {
            setReconcileTargetBalance(targetBal);
          }}
        />
      )}

      {/* FR-140: Focused Loan Update Balance Modal (positive principal input) */}
      {currentAccount?.accountGroup === "loan" && (
        <Dialog.Root
          open={loanUpdateBalOpen}
          onOpenChange={setLoanUpdateBalOpen}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
            <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between">
                <Dialog.Title className="text-base font-semibold text-slate-900">
                  Update Loan Balance — {currentAccount.name}
                </Dialog.Title>
                <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                  <X className="h-4 w-4" />
                </Dialog.Close>
              </div>
              <form
                onSubmit={handleLoanUpdateBalanceSubmit}
                className="space-y-4 text-xs"
              >
                <p className="text-slate-600">
                  Enter the current remaining principal owed on this loan.
                  Envelo will record a balance adjustment while keeping this
                  account as a loan liability.
                </p>
                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <span className="text-slate-500">Current Principal Owed</span>
                  <span
                    data-money="true"
                    className="font-bold tabular-nums text-slate-900"
                  >
                    {formatMoney(
                      absBigInt(BigInt(currentAccount.workingBalance)),
                      plan,
                    )}
                  </span>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    New Remaining Principal
                  </label>
                  <MoneyInput
                    valueMilliunits={loanPrincipalDraft}
                    formatSettings={plan}
                    onCommit={(v) => setLoanPrincipalDraft(absBigInt(v))}
                    onLiveChange={(v) => setLoanPrincipalDraft(absBigInt(v))}
                    autoFocus
                    ariaLabel="New Remaining Principal"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right text-base font-semibold tabular-nums focus:border-teal-600"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </Dialog.Close>
                  <button
                    type="submit"
                    disabled={loanUpdatingBal}
                    className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                  >
                    {loanUpdatingBal ? "Updating..." : "Update Balance"}
                  </button>
                </div>
              </form>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}

      {/* File Import Modal */}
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

      {/* Mobile/Tablet Edit Transaction Sheet (<1024px) */}
      <Dialog.Root
        open={Boolean(mobileEditTx)}
        onOpenChange={(open) => {
          if (!open) setMobileEditTx(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px]" />
          <Dialog.Content className="fixed right-0 bottom-0 left-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border-t border-slate-200 bg-white shadow-2xl md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-3xl md:border">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <Dialog.Title className="text-sm font-bold text-slate-900">
                Edit Transaction
              </Dialog.Title>
              <div className="flex items-center gap-2">
                {mobileEditTx && (
                  <button
                    type="button"
                    onClick={() => {
                      const txToDelete = mobileEditTx;
                      setMobileEditTx(null);
                      void handleDeleteTx(txToDelete);
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                )}
                <Dialog.Close className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                  <X className="h-4 w-4" />
                </Dialog.Close>
              </div>
            </div>
            <div
              className="flex-1 overflow-y-auto"
              style={{
                paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
              }}
            >
              {mobileEditTx && (
                <TransactionFormRow
                  plan={plan}
                  accounts={accounts}
                  defaultAccountId={mobileEditTx.accountId}
                  showAccountColumn={true}
                  payees={payees}
                  categories={categories}
                  flagLabels={flagLabels}
                  initialTx={mobileEditTx}
                  onCategoryCreated={refreshCategoriesOnly}
                  onSave={async (payload) => {
                    await handleUpdateTx(mobileEditTx.id, payload);
                    setMobileEditTx(null);
                  }}
                  onCancel={() => setMobileEditTx(null)}
                />
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Mobile/Tablet Edit Scheduled Transaction Sheet (<1024px) */}
      <Dialog.Root
        open={Boolean(mobileEditScheduled)}
        onOpenChange={(open) => {
          if (!open) setMobileEditScheduled(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px]" />
          <Dialog.Content className="fixed right-0 bottom-0 left-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border-t border-slate-200 bg-white shadow-2xl md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-3xl md:border">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <Dialog.Title className="text-sm font-bold text-slate-900">
                Edit Scheduled Transaction
              </Dialog.Title>
              <Dialog.Close className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>
            <div
              className="flex-1 overflow-y-auto"
              style={{
                paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
              }}
            >
              {mobileEditScheduled && (
                <TransactionFormRow
                  plan={plan}
                  accounts={accounts}
                  defaultAccountId={mobileEditScheduled.accountId}
                  showAccountColumn={true}
                  payees={payees}
                  categories={categories}
                  flagLabels={flagLabels}
                  initialScheduled={mobileEditScheduled}
                  onCategoryCreated={refreshCategoriesOnly}
                  onSave={async (payload) => {
                    await handleUpdateScheduled(mobileEditScheduled.id, payload);
                    setMobileEditScheduled(null);
                  }}
                  onCancel={() => setMobileEditScheduled(null)}
                />
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Receipt Attachments Modal */}
      {attachmentTxId &&
        (() => {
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
