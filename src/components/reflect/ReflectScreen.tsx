"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import { ChevronLeft, ChevronRight, Download, Filter } from "lucide-react";
import { usePlan } from "@/components/shell/PlanProvider";
import { MobileMoreMenu } from "@/components/shell/MobileNavShell";
import type { CategoryOptionDTO } from "@/lib/types";
import {
  addMonths,
  currentMonthKey,
  formatMonthShort,
  todayIsoDate,
} from "@/domain/formatting";
import { apiFetch } from "@/lib/client-api";
import {
  SpendingBreakdownView,
  type SpendingBreakdownDTO,
} from "./SpendingBreakdownView";
import {
  SpendingTrendsView,
  type SpendingTrendsDTO,
} from "./SpendingTrendsView";
import { NetWorthView, type NetWorthDTO } from "./NetWorthView";
import {
  IncomeVsExpenseView,
  type IncomeVsExpenseDTO,
} from "./IncomeVsExpenseView";
import {
  AgeOfMoneyView,
  type AgeOfMoneyDTO,
  type DaysOfBufferingDTO,
} from "./AgeOfMoneyView";
import {
  FinancialHealthView,
  type FinancialHealthDTO,
} from "./FinancialHealthView";
import type { BufferingLookback } from "@/domain/reports-engine";
import {
  ReportDrilldownModal,
  type ReportDrilldownRequest,
} from "./ReportDrilldownModal";

export type ReportType =
  | "spending-breakdown"
  | "spending-trends"
  | "net-worth"
  | "income-expense"
  | "age-of-money"
  | "financial-health";

type RangePreset =
  | "this_month"
  | "last_3_months"
  | "last_6_months"
  | "last_12_months"
  | "ytd"
  | "last_year"
  | "all_dates"
  | "custom";

function lastDayOfMonthIso(monthKey: string): string {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
}

function monthDiff(startMonth: string, endMonth: string): number {
  const [sy, sm] = startMonth.split("-").map(Number);
  const [ey, em] = endMonth.split("-").map(Number);
  return (ey! - sy!) * 12 + (em! - sm!);
}

function computeReportRange(
  preset: RangePreset,
  stepOffset: number,
): {
  startDate: string;
  endDate: string;
  startMonth: string;
  endMonth: string;
  allDates: boolean;
} {
  const curMonth = currentMonthKey();
  const today = todayIsoDate();
  const year = Number(curMonth.slice(0, 4));

  if (preset === "all_dates") {
    return {
      startDate: `${curMonth}-01`,
      endDate: today,
      startMonth: curMonth,
      endMonth: curMonth,
      allDates: true,
    };
  }

  let spanMonths = 6;
  let baseStartMonth = addMonths(curMonth, -5);
  let baseEndMonth = curMonth;
  let baseStartDate = `${baseStartMonth}-01`;
  let baseEndDate = today;

  switch (preset) {
    case "this_month":
      spanMonths = 1;
      baseStartMonth = curMonth;
      baseEndMonth = curMonth;
      baseStartDate = `${curMonth}-01`;
      baseEndDate = today;
      break;
    case "last_3_months":
      spanMonths = 3;
      baseStartMonth = addMonths(curMonth, -2);
      baseEndMonth = curMonth;
      baseStartDate = `${baseStartMonth}-01`;
      baseEndDate = today;
      break;
    case "last_6_months":
      spanMonths = 6;
      baseStartMonth = addMonths(curMonth, -5);
      baseEndMonth = curMonth;
      baseStartDate = `${baseStartMonth}-01`;
      baseEndDate = today;
      break;
    case "last_12_months":
      spanMonths = 12;
      baseStartMonth = addMonths(curMonth, -11);
      baseEndMonth = curMonth;
      baseStartDate = `${baseStartMonth}-01`;
      baseEndDate = today;
      break;
    case "ytd":
      spanMonths = 12;
      baseStartMonth = `${year}-01`;
      baseEndMonth = curMonth;
      baseStartDate = `${year}-01-01`;
      baseEndDate = today;
      break;
    case "last_year":
      spanMonths = 12;
      baseStartMonth = `${year - 1}-01`;
      baseEndMonth = `${year - 1}-12`;
      baseStartDate = `${year - 1}-01-01`;
      baseEndDate = `${year - 1}-12-31`;
      break;
  }

  if (stepOffset === 0) {
    return {
      startDate: baseStartDate,
      endDate: baseEndDate,
      startMonth: baseStartMonth,
      endMonth: baseEndMonth,
      allDates: false,
    };
  }

  if (preset === "ytd" || preset === "last_year") {
    const targetYear =
      (preset === "last_year" ? year - 1 : year) + stepOffset;
    const sm = `${targetYear}-01`;
    const em = targetYear === year ? curMonth : `${targetYear}-12`;
    return {
      startDate: `${targetYear}-01-01`,
      endDate: targetYear === year ? today : `${targetYear}-12-31`,
      startMonth: sm,
      endMonth: em,
      allDates: false,
    };
  }

  const shift = stepOffset * spanMonths;
  const sm = addMonths(baseStartMonth, shift);
  const em = addMonths(baseEndMonth, shift);
  return {
    startDate: `${sm}-01`,
    endDate: lastDayOfMonthIso(em),
    startMonth: sm,
    endMonth: em,
    allDates: false,
  };
}

const VALID_RANGE_PRESETS = new Set<RangePreset>([
  "this_month",
  "last_3_months",
  "last_6_months",
  "last_12_months",
  "ytd",
  "last_year",
  "all_dates",
  "custom",
]);

function parseUrlSelection(param: string | null): string[] | null {
  if (param === null) return null; // All
  if (param === "none" || param === "") return []; // Explicit None
  return param.split(",").filter(Boolean);
}

export function ReflectScreen({ reportType }: { reportType: ReportType }) {
  const { plan, accounts, dataVersion } = usePlan();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Persisted Reflect filters per plan (survives navigating away to Plan/Accounts & reloads)
  const reflectFiltersKey = `envelo_reflect_filters_v1_${plan.id}`;
  const [reflectFiltersLoaded, setReflectFiltersLoaded] = useState(false);

  // FR-141: Initialize filters from URL search params; if none in URL, hydrate from localStorage
  const [rangePreset, setRangePreset] = useState<RangePreset>(() => {
    const r = searchParams.get("range");
    return r && VALID_RANGE_PRESETS.has(r as RangePreset)
      ? (r as RangePreset)
      : "last_6_months";
  });
  const [stepOffset, setStepOffset] = useState(() => {
    const s = Number(searchParams.get("step") ?? "0");
    return Number.isFinite(s) ? Math.trunc(s) : 0;
  });
  const [customStart, setCustomStart] = useState(
    () =>
      searchParams.get("from") || `${addMonths(currentMonthKey(), -5)}-01`,
  );
  const [customEnd, setCustomEnd] = useState(
    () => searchParams.get("to") || todayIsoDate(),
  );
  const [aomRangeMonths, setAomRangeMonths] = useState<6 | 12 | 24>(() => {
    const v = Number(searchParams.get("aom") ?? "6");
    return v === 24 ? 24 : v === 12 ? 12 : 6;
  });
  const [dobLookback, setDobLookback] = useState<BufferingLookback>(() => {
    const lb = searchParams.get("lookback");
    return lb === "3M" || lb === "6M" || lb === "12M" || lb === "all"
      ? lb
      : "6M";
  });
  // null = All, [] = Select None, string[] = specific subset (FR-141)
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[] | null>(
    () => parseUrlSelection(searchParams.get("accounts")),
  );
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<
    string[] | null
  >(() => parseUrlSelection(searchParams.get("categories")));

  useEffect(() => {
    const hasUrlParams = searchParams.toString().length > 0;
    if (!hasUrlParams) {
      try {
        const raw = window.localStorage.getItem(reflectFiltersKey);
        if (raw) {
          const saved = JSON.parse(raw) as Partial<{
            rangePreset: RangePreset;
            stepOffset: number;
            customStart: string;
            customEnd: string;
            selectedAccountIds: string[] | null;
            selectedCategoryIds: string[] | null;
            aomRangeMonths: 6 | 12 | 24;
            dobLookback: BufferingLookback;
          }>;
          if (saved.rangePreset && VALID_RANGE_PRESETS.has(saved.rangePreset)) {
            setRangePreset(saved.rangePreset);
          }
          if (typeof saved.stepOffset === "number" && Number.isFinite(saved.stepOffset)) {
            setStepOffset(Math.trunc(saved.stepOffset));
          }
          if (typeof saved.customStart === "string" && saved.customStart) {
            setCustomStart(saved.customStart);
          }
          if (typeof saved.customEnd === "string" && saved.customEnd) {
            setCustomEnd(saved.customEnd);
          }
          if (saved.selectedAccountIds === null) {
            setSelectedAccountIds(null);
          } else if (Array.isArray(saved.selectedAccountIds)) {
            const validAccIds = new Set(accounts.map((a) => a.id));
            setSelectedAccountIds(
              validAccIds.size > 0
                ? saved.selectedAccountIds.filter((id) => validAccIds.has(id))
                : saved.selectedAccountIds,
            );
          }
          if (
            saved.selectedCategoryIds === null ||
            Array.isArray(saved.selectedCategoryIds)
          ) {
            setSelectedCategoryIds(saved.selectedCategoryIds);
          }
          if (
            saved.aomRangeMonths === 6 ||
            saved.aomRangeMonths === 12 ||
            saved.aomRangeMonths === 24
          ) {
            setAomRangeMonths(saved.aomRangeMonths);
          }
          if (
            saved.dobLookback === "3M" ||
            saved.dobLookback === "6M" ||
            saved.dobLookback === "12M" ||
            saved.dobLookback === "all"
          ) {
            setDobLookback(saved.dobLookback);
          }
        }
      } catch {
        // ignore storage errors
      }
    }
    setReflectFiltersLoaded(true);
    // Hydrate once per plan mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reflectFiltersKey]);

  useEffect(() => {
    if (!reflectFiltersLoaded) return;
    try {
      window.localStorage.setItem(
        reflectFiltersKey,
        JSON.stringify({
          rangePreset,
          stepOffset,
          customStart,
          customEnd,
          selectedAccountIds,
          selectedCategoryIds,
          aomRangeMonths,
          dobLookback,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }, [
    reflectFiltersKey,
    reflectFiltersLoaded,
    rangePreset,
    stepOffset,
    customStart,
    customEnd,
    selectedAccountIds,
    selectedCategoryIds,
    aomRangeMonths,
    dobLookback,
  ]);
  // Essential categories & emergency accounts for Financial Health (FR-125), persisted per plan
  const healthPrefsKey = `envelo_health_prefs_v1_${plan.id}`;
  const [essentialCategoryIds, setEssentialCategoryIds] = useState<
    string[] | null
  >(null);
  const [emergencyAccountIds, setEmergencyAccountIds] = useState<string[]>([]);
  const [healthPrefsLoaded, setHealthPrefsLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(healthPrefsKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<{
          essentialCategoryIds: string[] | null;
          emergencyAccountIds: string[];
        }>;
        if (
          parsed.essentialCategoryIds === null ||
          Array.isArray(parsed.essentialCategoryIds)
        ) {
          setEssentialCategoryIds(parsed.essentialCategoryIds);
        }
        if (Array.isArray(parsed.emergencyAccountIds)) {
          setEmergencyAccountIds(parsed.emergencyAccountIds);
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      setHealthPrefsLoaded(true);
    }
  }, [healthPrefsKey]);

  useEffect(() => {
    if (!healthPrefsLoaded) return;
    try {
      window.localStorage.setItem(
        healthPrefsKey,
        JSON.stringify({ essentialCategoryIds, emergencyAccountIds }),
      );
    } catch {
      // ignore
    }
  }, [
    healthPrefsKey,
    healthPrefsLoaded,
    essentialCategoryIds,
    emergencyAccountIds,
  ]);
  const [categories, setCategories] = useState<CategoryOptionDTO[]>([]);

  const [spendingData, setSpendingData] = useState<SpendingBreakdownDTO | null>(
    null,
  );
  const [trendsData, setTrendsData] = useState<SpendingTrendsDTO | null>(null);
  const [netWorthData, setNetWorthData] = useState<NetWorthDTO | null>(null);
  const [pnlData, setPnlData] = useState<IncomeVsExpenseDTO | null>(null);
  const [aomData, setAomData] = useState<AgeOfMoneyDTO | null>(null);
  const [dobData, setDobData] = useState<DaysOfBufferingDTO | null>(null);
  const [healthData, setHealthData] = useState<FinancialHealthDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [drilldownReq, setDrilldownReq] =
    useState<ReportDrilldownRequest | null>(null);

  useEffect(() => {
    apiFetch<{ categories: CategoryOptionDTO[] }>(
      `/api/plans/${plan.id}/categories`,
    ).then((res) =>
      setCategories(
        res.categories.filter((c) => !c.isRta && !c.isCreditCardPayment),
      ),
    );
  }, [plan.id]);

  // Group categories by parent groupName for grouped multi-select (FR-108)
  const groupedCategories = useMemo(() => {
    const map = new Map<string, CategoryOptionDTO[]>();
    for (const c of categories) {
      const arr = map.get(c.groupName) ?? [];
      arr.push(c);
      map.set(c.groupName, arr);
    }
    return Array.from(map.entries()).map(([groupName, items]) => ({
      groupName,
      items,
    }));
  }, [categories]);

  const activeRange = useMemo(() => {
    if (rangePreset === "custom") {
      return {
        startDate: customStart,
        endDate: customEnd,
        startMonth: customStart.slice(0, 7),
        endMonth: customEnd.slice(0, 7),
        allDates: false,
      };
    }
    return computeReportRange(rangePreset, stepOffset);
  }, [rangePreset, stepOffset, customStart, customEnd]);

  const handleStepRange = (direction: -1 | 1) => {
    if (rangePreset === "all_dates") return;
    if (rangePreset === "custom") {
      const span = Math.max(
        1,
        monthDiff(customStart.slice(0, 7), customEnd.slice(0, 7)) + 1,
      );
      const nextStartMonth = addMonths(customStart.slice(0, 7), direction * span);
      const nextEndMonth = addMonths(customEnd.slice(0, 7), direction * span);
      setCustomStart(`${nextStartMonth}-01`);
      setCustomEnd(lastDayOfMonthIso(nextEndMonth));
      return;
    }
    setStepOffset((prev) => prev + direction);
  };

  // FR-141: Serialize active filters into URL search params for cross-tab persistence
  const filterQueryString = useMemo(() => {
    const params = new URLSearchParams();
    if (rangePreset !== "last_6_months") params.set("range", rangePreset);
    if (stepOffset !== 0) params.set("step", String(stepOffset));
    if (rangePreset === "custom") {
      if (customStart) params.set("from", customStart);
      if (customEnd) params.set("to", customEnd);
    }
    if (selectedAccountIds !== null) {
      params.set(
        "accounts",
        selectedAccountIds.length === 0 ? "none" : selectedAccountIds.join(","),
      );
    }
    if (selectedCategoryIds !== null) {
      params.set(
        "categories",
        selectedCategoryIds.length === 0
          ? "none"
          : selectedCategoryIds.join(","),
      );
    }
    if (aomRangeMonths !== 6) params.set("aom", String(aomRangeMonths));
    if (dobLookback !== "6M") params.set("lookback", dobLookback);
    return params.toString();
  }, [
    rangePreset,
    stepOffset,
    customStart,
    customEnd,
    selectedAccountIds,
    selectedCategoryIds,
    aomRangeMonths,
    dobLookback,
  ]);

  useEffect(() => {
    if (!reflectFiltersLoaded) return;
    const currentQs = searchParams.toString();
    if (filterQueryString !== currentQs) {
      router.replace(
        filterQueryString ? `${pathname}?${filterQueryString}` : pathname,
        { scroll: false },
      );
    }
  }, [reflectFiltersLoaded, filterQueryString, pathname, router, searchParams]);

  const filterQuerySuffix = filterQueryString ? `?${filterQueryString}` : "";

  const buildQueryParams = useCallback(() => {
    const params = new URLSearchParams();
    params.set("type", reportType);
    if (reportType === "age-of-money") {
      params.set("rangeMonths", String(aomRangeMonths));
      params.set("lookback", dobLookback);
      return params;
    }
    if (reportType === "financial-health") {
      params.set("targetMonth", activeRange.endMonth);
      if (selectedAccountIds !== null) {
        params.set("accountIds", selectedAccountIds.join(","));
      }
      if (essentialCategoryIds !== null) {
        params.set("essentialCategoryIds", essentialCategoryIds.join(","));
      }
      if (emergencyAccountIds.length > 0) {
        params.set("emergencyAccountIds", emergencyAccountIds.join(","));
      }
      return params;
    }

    if (activeRange.allDates) {
      params.set("allDates", "true");
    } else {
      params.set("startDate", activeRange.startDate);
      params.set("endDate", activeRange.endDate);
      params.set("startMonth", activeRange.startMonth);
      params.set("endMonth", activeRange.endMonth);
    }
    if (selectedAccountIds !== null) {
      params.set("accountIds", selectedAccountIds.join(","));
    }
    if (selectedCategoryIds !== null && reportType !== "net-worth") {
      params.set("categoryIds", selectedCategoryIds.join(","));
    }
    return params;
  }, [
    reportType,
    aomRangeMonths,
    dobLookback,
    essentialCategoryIds,
    emergencyAccountIds,
    activeRange,
    selectedAccountIds,
    selectedCategoryIds,
  ]);

  useEffect(() => {
    if (!reflectFiltersLoaded) return;
    if (reportType === "financial-health" && !healthPrefsLoaded) return;
    let active = true;
    setLoading(true);
    const params = buildQueryParams();
    apiFetch<{ report: unknown; daysOfBuffering?: DaysOfBufferingDTO }>(
      `/api/plans/${plan.id}/reports?${params.toString()}`,
    )
      .then((res) => {
        if (!active) return;
        if (reportType === "spending-breakdown") {
          setSpendingData(res.report as SpendingBreakdownDTO);
        } else if (reportType === "spending-trends") {
          setTrendsData(res.report as SpendingTrendsDTO);
        } else if (reportType === "net-worth") {
          setNetWorthData(res.report as NetWorthDTO);
        } else if (reportType === "income-expense") {
          setPnlData(res.report as IncomeVsExpenseDTO);
        } else if (reportType === "financial-health") {
          setHealthData(res.report as FinancialHealthDTO);
        } else {
          setAomData(res.report as AgeOfMoneyDTO);
          setDobData(res.daysOfBuffering ?? null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    plan.id,
    reportType,
    buildQueryParams,
    dataVersion,
    reflectFiltersLoaded,
    healthPrefsLoaded,
  ]);

  const exportUrl = `/api/plans/${plan.id}/reports?${buildQueryParams().toString()}&format=csv`;

  const toggleItem = (
    id: string,
    current: string[] | null,
    setter: React.Dispatch<React.SetStateAction<string[] | null>>,
    allIds: string[],
  ) => {
    const base = current === null ? allIds : current;
    const next = base.includes(id)
      ? base.filter((x) => x !== id)
      : [...base, id];
    setter(allIds.length > 0 && next.length === allIds.length ? null : next);
  };

  const toggleCategoryGroup = (groupItems: CategoryOptionDTO[]) => {
    const allIds = categories.map((c) => c.id);
    const currentSet = new Set(
      selectedCategoryIds === null ? allIds : selectedCategoryIds,
    );
    const groupIds = groupItems.map((c) => c.id);
    const allGroupSelected = groupIds.every((id) => currentSet.has(id));
    if (allGroupSelected) {
      for (const id of groupIds) currentSet.delete(id);
    } else {
      for (const id of groupIds) currentSet.add(id);
    }
    const next = Array.from(currentSet);
    setSelectedCategoryIds(
      allIds.length > 0 && next.length === allIds.length ? null : next,
    );
  };

  const openDrilldown = useCallback(
    (
      partial: Omit<
        ReportDrilldownRequest,
        "accountIds" | "categoryIds" | "allDates"
      > & {
        startDate?: string;
        endDate?: string;
      },
    ) => {
      const useAllDates =
        activeRange.allDates && !partial.startDate && !partial.endDate;
      setDrilldownReq({
        ...partial,
        startDate: partial.startDate ?? activeRange.startDate,
        endDate: partial.endDate ?? activeRange.endDate,
        allDates: useAllDates,
        accountIds: selectedAccountIds ?? undefined,
        categoryIds:
          reportType !== "net-worth"
            ? (selectedCategoryIds ?? undefined)
            : undefined,
      });
    },
    [activeRange, selectedAccountIds, selectedCategoryIds, reportType],
  );

  // Display resolved range summary badge
  const resolvedRangeLabel = useMemo(() => {
    if (reportType === "spending-breakdown" && spendingData?.resolvedStartDate && spendingData?.resolvedEndDate) {
      return `${formatMonthShort(spendingData.resolvedStartDate.slice(0, 7))} – ${formatMonthShort(spendingData.resolvedEndDate.slice(0, 7))}`;
    }
    if (reportType === "spending-trends" && trendsData?.resolvedStartMonth && trendsData?.resolvedEndMonth) {
      return `${formatMonthShort(trendsData.resolvedStartMonth)} – ${formatMonthShort(trendsData.resolvedEndMonth)}`;
    }
    if (reportType === "net-worth" && netWorthData?.resolvedStartMonth && netWorthData?.resolvedEndMonth) {
      return `${formatMonthShort(netWorthData.resolvedStartMonth)} – ${formatMonthShort(netWorthData.resolvedEndMonth)}`;
    }
    if (reportType === "income-expense" && pnlData?.resolvedStartMonth && pnlData?.resolvedEndMonth) {
      return `${formatMonthShort(pnlData.resolvedStartMonth)} – ${formatMonthShort(pnlData.resolvedEndMonth)}`;
    }
    if (activeRange.allDates) return "All Dates";
    if (activeRange.startMonth === activeRange.endMonth) {
      return formatMonthShort(activeRange.startMonth);
    }
    return `${formatMonthShort(activeRange.startMonth)} – ${formatMonthShort(activeRange.endMonth)}`;
  }, [reportType, spendingData, trendsData, netWorthData, pnlData, activeRange]);

  const tabs: Array<{ id: ReportType; label: string }> = [
    { id: "spending-breakdown", label: "Spending Breakdown" },
    { id: "spending-trends", label: "Spending Trends" },
    { id: "net-worth", label: "Net Worth" },
    { id: "income-expense", label: "Income v Expense" },
    { id: "age-of-money", label: "Age of Money & Buffer" },
    { id: "financial-health", label: "Financial Health" },
  ];

  const mobileRangePills: Array<{ id: RangePreset; label: string }> = [
    { id: "this_month", label: "1M" },
    { id: "last_3_months", label: "3M" },
    { id: "last_6_months", label: "6M" },
    { id: "last_12_months", label: "12M" },
    { id: "ytd", label: "YTD" },
    { id: "all_dates", label: "ALL" },
  ];

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-50">
      <header className="safe-pt shrink-0 border-b border-slate-200 bg-white px-4 pt-2 lg:px-6 lg:pt-4">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 lg:text-xl lg:font-bold">
            Reflect
          </h1>
          <div className="flex items-center gap-2">
            <a
              href={exportUrl}
              download
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 lg:rounded-lg"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export CSV</span>
              <span className="sm:hidden">CSV</span>
            </a>
            <div className="lg:hidden">
              <MobileMoreMenu />
            </div>
          </div>
        </div>

        {/* Mobile/Tablet Horizontal Scrollable Pill Tabs (<lg) */}
        <nav className="no-scrollbar mt-2.5 flex flex-nowrap gap-1.5 overflow-x-auto pb-2.5 lg:hidden">
          {tabs.map((tab) => {
            const active = tab.id === reportType;
            return (
              <Link
                key={tab.id}
                href={`/plans/${plan.id}/reflect/${tab.id}${filterQuerySuffix}`}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  active
                    ? "bg-teal-600 text-white shadow-2xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>

        {/* Desktop Underline Tabs (lg+) */}
        <nav className="mt-3 hidden flex-wrap gap-6 lg:flex">
          {tabs.map((tab) => {
            const active = tab.id === reportType;
            return (
              <Link
                key={tab.id}
                href={`/plans/${plan.id}/reflect/${tab.id}${filterQuerySuffix}`}
                className={`border-b-2 pb-2.5 text-sm font-semibold transition ${
                  active
                    ? "border-teal-600 text-teal-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </header>

      {/* Shared Filters Bar (hidden on Age of Money which uses 6m/1y/2y controls) */}
      {reportType !== "age-of-money" && (
        <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-2.5 text-xs lg:px-6">
          {/* Mobile/Tablet iOS Segmented Range Pills + Centered Date Stepper (<lg, mirrors IMG_1374) */}
          <div className="space-y-2 lg:hidden">
            <div className="grid grid-cols-6 gap-1 rounded-full bg-slate-100 p-1">
              {mobileRangePills.map((p) => {
                const active = rangePreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setRangePreset(p.id);
                      setStepOffset(0);
                    }}
                    className={`rounded-full py-1.5 text-center text-xs font-bold transition ${
                      active
                        ? "bg-white text-teal-700 shadow-2xs"
                        : "text-slate-600"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleStepRange(-1)}
                disabled={rangePreset === "all_dates"}
                aria-label="Previous period"
                className="flex h-8 w-8 items-center justify-center rounded-full text-teal-700 active:bg-slate-100 disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-2 text-center">
                <span className="text-xs font-bold text-slate-700">
                  {resolvedRangeLabel}
                </span>
                {stepOffset !== 0 &&
                  rangePreset !== "custom" &&
                  rangePreset !== "all_dates" && (
                    <button
                      type="button"
                      onClick={() => setStepOffset(0)}
                      className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700"
                    >
                      Today
                    </button>
                  )}
              </div>

              <button
                type="button"
                onClick={() => handleStepRange(1)}
                disabled={rangePreset === "all_dates"}
                aria-label="Next period"
                className="flex h-8 w-8 items-center justify-center rounded-full text-teal-700 active:bg-slate-100 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2 lg:mt-0">
          <div className="hidden items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 lg:inline-flex">
            <button
              type="button"
              onClick={() => handleStepRange(-1)}
              disabled={rangePreset === "all_dates"}
              title="Previous period"
              aria-label="Previous period"
              className="border-r border-slate-200 px-2 py-1.5 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <select
              value={rangePreset}
              onChange={(e) => {
                setRangePreset(e.target.value as RangePreset);
                setStepOffset(0);
              }}
              className="bg-transparent px-2.5 py-1.5 font-medium text-slate-800 outline-none"
            >
              <option value="this_month">This Month</option>
              <option value="last_3_months">Last 3 Months</option>
              <option value="last_6_months">Last 6 Months</option>
              <option value="last_12_months">Last 12 Months</option>
              <option value="ytd">Year To Date</option>
              <option value="last_year">Last Year</option>
              <option value="all_dates">All Dates</option>
              <option value="custom">Custom Range</option>
            </select>
            <button
              type="button"
              onClick={() => handleStepRange(1)}
              disabled={rangePreset === "all_dates"}
              title="Next period"
              aria-label="Next period"
              className="border-l border-slate-200 px-2 py-1.5 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <span className="hidden rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600 lg:inline">
            {resolvedRangeLabel}
          </span>

          {stepOffset !== 0 && rangePreset !== "custom" && rangePreset !== "all_dates" && (
            <button
              type="button"
              onClick={() => setStepOffset(0)}
              className="hidden text-[11px] font-semibold text-teal-700 hover:underline lg:inline"
            >
              Reset to current
            </button>
          )}

          {rangePreset === "custom" && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
              />
            </div>
          )}

          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                <Filter className="h-3.5 w-3.5 text-slate-400" />
                {selectedAccountIds === null
                  ? "All Accounts"
                  : selectedAccountIds.length === 0
                    ? "No Accounts"
                    : `${selectedAccountIds.length} ${selectedAccountIds.length === 1 ? "Account" : "Accounts"}`}
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                sideOffset={6}
                align="start"
                className="z-50 max-h-72 w-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl"
              >
                <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="font-semibold text-slate-700">Accounts</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedAccountIds(null)}
                      className="font-medium text-teal-700 hover:underline"
                    >
                      Select All
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setSelectedAccountIds([])}
                      className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
                    >
                      Select None
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {accounts.map((a) => (
                    <label
                      key={a.id}
                      className="flex cursor-pointer items-center gap-2 text-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={
                          selectedAccountIds === null ||
                          selectedAccountIds.includes(a.id)
                        }
                        onChange={() =>
                          toggleItem(
                            a.id,
                            selectedAccountIds,
                            setSelectedAccountIds,
                            accounts.map((x) => x.id),
                          )
                        }
                      />
                      <span className="truncate">{a.name}</span>
                    </label>
                  ))}
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>

          {reportType !== "net-worth" && reportType !== "financial-health" && (
            <Popover.Root>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Filter className="h-3.5 w-3.5 text-slate-400" />
                  {selectedCategoryIds === null
                    ? "All Categories"
                    : selectedCategoryIds.length === 0
                      ? "No Categories"
                      : `${selectedCategoryIds.length} ${selectedCategoryIds.length === 1 ? "Category" : "Categories"}`}
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  sideOffset={6}
                  align="start"
                  className="z-50 max-h-80 w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl"
                >
                  <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="font-semibold text-slate-700">
                      Categories
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedCategoryIds(null)}
                        className="font-medium text-teal-700 hover:underline"
                      >
                        Select All
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setSelectedCategoryIds([])}
                        className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
                      >
                        Select None
                      </button>
                    </div>
                  </div>
                  <div className="space-y-3">
                    {groupedCategories.map((grp) => {
                      const allChecked =
                        selectedCategoryIds === null ||
                        grp.items.every((c) =>
                          selectedCategoryIds.includes(c.id),
                        );
                      const someChecked =
                        !allChecked &&
                        selectedCategoryIds !== null &&
                        grp.items.some((c) =>
                          selectedCategoryIds.includes(c.id),
                        );
                      return (
                        <div key={grp.groupName} className="space-y-1">
                          <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-800">
                            <input
                              type="checkbox"
                              checked={allChecked}
                              ref={(el) => {
                                if (el) el.indeterminate = someChecked;
                              }}
                              onChange={() => toggleCategoryGroup(grp.items)}
                            />
                            <span className="truncate">{grp.groupName}</span>
                          </label>
                          <div className="space-y-1 pl-5">
                            {grp.items.map((c) => (
                              <label
                                key={c.id}
                                className="flex cursor-pointer items-center gap-2 text-slate-600 hover:text-slate-900"
                              >
                                <input
                                  type="checkbox"
                                  checked={
                                    selectedCategoryIds === null ||
                                    selectedCategoryIds.includes(c.id)
                                  }
                                  onChange={() =>
                                    toggleItem(
                                      c.id,
                                      selectedCategoryIds,
                                      setSelectedCategoryIds,
                                      categories.map((x) => x.id),
                                    )
                                  }
                                />
                                <span className="truncate">{c.name}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          )}
          </div>
        </div>
      )}

      <main className="safe-pb-nav relative flex-1 overflow-y-auto p-3.5 md:p-5 lg:p-6">
        {loading &&
        !(
          (reportType === "spending-breakdown" && spendingData) ||
          (reportType === "spending-trends" && trendsData) ||
          (reportType === "net-worth" && netWorthData) ||
          (reportType === "income-expense" && pnlData) ||
          (reportType === "age-of-money" && aomData) ||
          (reportType === "financial-health" && healthData)
        ) ? (
          <div className="py-16 text-center text-sm text-slate-400">
            Computing report...
          </div>
        ) : (
          <div
            className={
              loading ? "transition-opacity duration-150 opacity-75" : ""
            }
          >
            {reportType === "spending-breakdown" && spendingData ? (
              <SpendingBreakdownView
                plan={plan}
                data={spendingData}
                onDrilldown={openDrilldown}
              />
            ) : reportType === "spending-trends" && trendsData ? (
              <SpendingTrendsView
                plan={plan}
                data={trendsData}
                onDrilldown={openDrilldown}
              />
            ) : reportType === "net-worth" && netWorthData ? (
              <NetWorthView plan={plan} data={netWorthData} />
            ) : reportType === "income-expense" && pnlData ? (
              <IncomeVsExpenseView
                plan={plan}
                data={pnlData}
                onDrilldown={openDrilldown}
              />
            ) : reportType === "age-of-money" && aomData ? (
              <AgeOfMoneyView
                plan={plan}
                data={aomData}
                daysOfBuffering={dobData}
                rangeMonths={aomRangeMonths}
                onRangeChange={setAomRangeMonths}
                lookback={dobLookback}
                onLookbackChange={setDobLookback}
              />
            ) : reportType === "financial-health" && healthData ? (
              <FinancialHealthView
                plan={plan}
                data={healthData}
                categories={categories}
                accounts={accounts}
                selectedEssentialCategoryIds={essentialCategoryIds}
                onEssentialCategoryIdsChange={setEssentialCategoryIds}
                selectedEmergencyAccountIds={emergencyAccountIds}
                onEmergencyAccountIdsChange={setEmergencyAccountIds}
                onDrilldown={openDrilldown}
              />
            ) : null}
          </div>
        )}
      </main>

      <ReportDrilldownModal
        plan={plan}
        request={drilldownReq}
        onClose={() => setDrilldownReq(null)}
      />
    </div>
  );
}
