"use client";

import React, { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { ArrowLeft, ChevronDown, ChevronRight } from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import { formatDate, formatMoney } from "@/domain/formatting";
import type { ReportDrilldownRequest } from "./ReportDrilldownModal";

export interface SpendingBreakdownDTO {
  resolvedStartDate?: string;
  resolvedEndDate?: string;
  totalSpending: string;
  averageMonthlySpending: string;
  averageDailySpending: string;
  mostFrequentCategory: { name: string; count: number } | null;
  largestOutflow: {
    amount: string;
    payeeName: string;
    categoryName: string;
    date: string;
  } | null;
  byCategory: Array<{
    id: string;
    name: string;
    groupId?: string;
    groupName?: string;
    totalMilliunits: string;
    percentage: number;
    transactionCount: number;
  }>;
  byGroup: Array<{
    id: string;
    name: string;
    totalMilliunits: string;
    percentage: number;
    transactionCount: number;
  }>;
  positiveInflowCategories: Array<{
    id: string;
    name: string;
    groupName?: string;
    totalMilliunits: string;
    transactionCount: number;
  }>;
}

const CHART_COLORS = [
  "#4f46e5", // Indigo
  "#84cc16", // Lime
  "#f59e0b", // Amber
  "#f43f5e", // Rose
  "#0d9488", // Teal
  "#8b5cf6", // Violet
  "#0ea5e9", // Sky
  "#f97316", // Orange
  "#ec4899", // Pink
  "#10b981", // Emerald
  "#6366f1", // Soft indigo
  "#eab308", // Yellow
  "#14b8a6", // Bright teal
  "#a855f7", // Purple
  "#ef4444", // Red
];

const OTHER_SLICE_ID = "__other__";
const OTHER_SLICE_COLOR = "#cbd5e1";
const MAX_DONUT_SLICES = 15;

type DrilldownTrigger = (
  req: Omit<ReportDrilldownRequest, "accountIds" | "categoryIds" | "allDates">,
) => void;

interface DonutSlice {
  id: string;
  name: string;
  value: number;
  milliunits: bigint;
  percentage: number;
  transactionCount: number;
  color: string;
  isOther?: boolean;
  otherCount?: number;
}

function formatShortPct(pct: number): string {
  if (pct <= 0) return "0%";
  if (pct < 1) return "< 1%";
  return `${Math.round(pct)}%`;
}

function formatDetailedPct(pct: number): string {
  if (pct <= 0) return "0%";
  if (pct < 0.1) return "< 0.1%";
  if (pct < 1) return `${pct.toFixed(1)}%`;
  const rounded = Math.round(pct * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function SpendingBreakdownView({
  plan,
  data,
  onDrilldown,
}: {
  plan: PlanDTO;
  data: SpendingBreakdownDTO;
  onDrilldown?: DrilldownTrigger;
}) {
  const [mode, setMode] = useState<"categories" | "groups">("categories");
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [showPositive, setShowPositive] = useState(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const selectedGroup = useMemo(() => {
    if (mode !== "groups" || !selectedGroupId) return null;
    return data.byGroup.find((g) => g.id === selectedGroupId) ?? null;
  }, [mode, selectedGroupId, data.byGroup]);

  const isGroupDrillIn = selectedGroup !== null;
  const isTopLevelGroups = mode === "groups" && !isGroupDrillIn;

  const { rows, activeTotalSpending } = useMemo(() => {
    if (selectedGroup) {
      const groupCats = data.byCategory.filter(
        (c) =>
          (c.groupId && c.groupId === selectedGroup.id) ||
          (!c.groupId && c.groupName === selectedGroup.name),
      );
      let groupTotal = 0n;
      for (const c of groupCats) {
        groupTotal += BigInt(c.totalMilliunits);
      }
      const normalized = groupCats.map((c) => {
        const milli = BigInt(c.totalMilliunits);
        return {
          ...c,
          percentage:
            groupTotal > 0n
              ? Number((milli * 10000n) / groupTotal) / 100
              : 0,
        };
      });
      return {
        rows: normalized,
        activeTotalSpending: groupTotal,
      };
    }

    return {
      rows: mode === "categories" ? data.byCategory : data.byGroup,
      activeTotalSpending: BigInt(data.totalSpending),
    };
  }, [mode, selectedGroup, data.byCategory, data.byGroup, data.totalSpending]);

  const { slices, rowColorById, otherMemberIds } = useMemo(() => {
    const colorMap = new Map<string, string>();
    const otherIds = new Set<string>();
    const topRows = rows.slice(0, MAX_DONUT_SLICES);
    const tailRows = rows.slice(MAX_DONUT_SLICES);

    const donutSlices: DonutSlice[] = topRows.map((r, i) => {
      const color = CHART_COLORS[i % CHART_COLORS.length]!;
      colorMap.set(r.id, color);
      const milli = BigInt(r.totalMilliunits);
      return {
        id: r.id,
        name: r.name,
        value: Number(milli) / 1000,
        milliunits: milli,
        percentage: r.percentage,
        transactionCount: r.transactionCount,
        color,
      };
    });

    if (tailRows.length > 0) {
      let otherTotal = 0n;
      let otherTxns = 0;
      for (const r of tailRows) {
        otherTotal += BigInt(r.totalMilliunits);
        otherTxns += r.transactionCount;
        colorMap.set(r.id, OTHER_SLICE_COLOR);
        otherIds.add(r.id);
      }
      const otherPct =
        activeTotalSpending > 0n
          ? Number((otherTotal * 10000n) / activeTotalSpending) / 100
          : 0;
      donutSlices.push({
        id: OTHER_SLICE_ID,
        name: `All Other ${isTopLevelGroups ? "Groups" : "Categories"}`,
        value: Number(otherTotal) / 1000,
        milliunits: otherTotal,
        percentage: otherPct,
        transactionCount: otherTxns,
        color: OTHER_SLICE_COLOR,
        isOther: true,
        otherCount: tailRows.length,
      });
    }

    return {
      slices: donutSlices,
      rowColorById: colorMap,
      otherMemberIds: otherIds,
    };
  }, [rows, activeTotalSpending, isTopLevelGroups]);

  // Resolve which donut slice should remain full-opacity when hovering either a slice or a list row
  const activeSliceId = useMemo(() => {
    if (!hoveredId) return null;
    if (hoveredId === OTHER_SLICE_ID) return OTHER_SLICE_ID;
    if (otherMemberIds.has(hoveredId)) return OTHER_SLICE_ID;
    return hoveredId;
  }, [hoveredId, otherMemberIds]);

  // Resolve what to display inside the center of the donut
  const centerDisplay = useMemo(() => {
    const unitSingular = isTopLevelGroups ? "group" : "category";
    const unitPlural = isTopLevelGroups ? "groups" : "categories";

    if (!hoveredId) {
      return {
        title: selectedGroup ? selectedGroup.name : "Total Spending",
        amount: activeTotalSpending,
        subtitle:
          rows.length > 0
            ? `${rows.length} ${rows.length === 1 ? unitSingular : unitPlural}`
            : null,
        isHovered: false,
      };
    }

    if (hoveredId === OTHER_SLICE_ID) {
      const otherSlice = slices.find((s) => s.id === OTHER_SLICE_ID);
      if (otherSlice) {
        return {
          title: otherSlice.name,
          amount: otherSlice.milliunits,
          subtitle: `${formatDetailedPct(otherSlice.percentage)} · ${otherSlice.otherCount ?? 0} ${unitPlural}`,
          isHovered: true,
        };
      }
    }

    const row = rows.find((r) => r.id === hoveredId);
    if (row) {
      return {
        title: row.name,
        amount: BigInt(row.totalMilliunits),
        subtitle: `${formatDetailedPct(row.percentage)} · ${row.transactionCount} ${row.transactionCount === 1 ? "txn" : "txns"}`,
        isHovered: true,
      };
    }

    return {
      title: selectedGroup ? selectedGroup.name : "Total Spending",
      amount: activeTotalSpending,
      subtitle: null,
      isHovered: false,
    };
  }, [hoveredId, rows, slices, activeTotalSpending, isTopLevelGroups, selectedGroup]);

  const topRow = rows[0] ?? null;

  const handleRowOrSliceClick = (row: { id: string; name: string }) => {
    if (isTopLevelGroups) {
      setHoveredId(null);
      setSelectedGroupId(row.id);
      return;
    }
    if (!onDrilldown) return;
    onDrilldown({
      title: row.name,
      subtitle: selectedGroup
        ? `Spending Breakdown — ${selectedGroup.name}`
        : "Spending Breakdown — Category",
      filterCategoryId: row.id,
      kind: "expense",
      registerSearchTerm: `category:"${row.name}"`,
    });
  };

  const largestOutflowLabel = data.largestOutflow
    ? data.largestOutflow.payeeName &&
      data.largestOutflow.payeeName !== "Unknown"
      ? data.largestOutflow.payeeName
      : data.largestOutflow.categoryName
    : null;

  return (
    <div className="space-y-5">
      {/* Main YNAB-style Donut + Proportional Bar Breakdown */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Large Donut Card (desktop/iPad) + Horizontal Stacked Bar (iPhone, mirrors IMG_1374) */}
        <div className="flex flex-col rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:rounded-2xl sm:p-6 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              {selectedGroup ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setHoveredId(null);
                      setSelectedGroupId(null);
                    }}
                    className="mb-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 -ml-1.5 text-xs font-semibold text-teal-700 transition hover:bg-teal-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    All Groups
                  </button>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-sm font-semibold text-slate-700">
                      {selectedGroup.name}
                    </span>
                    <span className="text-xs text-slate-400">
                      ({formatDetailedPct(selectedGroup.percentage)} of total)
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-xs font-medium text-slate-500">
                  Total Spending
                </div>
              )}
              <div
                data-money="true"
                className="mt-0.5 text-2xl font-bold tracking-tight tabular-nums text-slate-900 sm:text-3xl"
              >
                {formatMoney(activeTotalSpending, plan)}
              </div>
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setHoveredId(null);
                  setSelectedGroupId(null);
                  setMode("categories");
                }}
                className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
                  mode === "categories"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Categories
              </button>
              <button
                type="button"
                onClick={() => {
                  setHoveredId(null);
                  setSelectedGroupId(null);
                  setMode("groups");
                }}
                className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
                  mode === "groups"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Groups
              </button>
            </div>
          </div>

          {slices.length === 0 ? (
            <div className="flex h-48 flex-1 items-center justify-center text-sm text-slate-400 sm:h-80">
              No spending in the selected range.
            </div>
          ) : (
            <>
              {/* Mobile iOS-style Horizontal Stacked Breakdown Bar (mirrors IMG_1374) */}
              <div className="mt-4 mb-2 sm:hidden">
                <div className="flex h-8 w-full gap-0.5 overflow-hidden rounded-xl bg-slate-100">
                  {slices.map((entry) => (
                    <div
                      key={entry.id}
                      style={{
                        width: `${Math.max(1.5, entry.percentage)}%`,
                        backgroundColor: entry.color,
                      }}
                      title={`${entry.name}: ${formatShortPct(entry.percentage)}`}
                      className="h-full first:rounded-l-xl last:rounded-r-xl"
                    />
                  ))}
                </div>
              </div>

              {/* Tablet & Desktop Interactive Donut Chart (sm+) */}
              <div className="relative my-2 hidden h-[340px] w-full flex-1 sm:block sm:h-[400px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={slices}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    startAngle={90}
                    endAngle={-270}
                    innerRadius="55%"
                    outerRadius="86%"
                    paddingAngle={slices.length > 10 ? 1 : 1.5}
                    minAngle={2}
                    cornerRadius={5}
                    stroke="none"
                    strokeWidth={0}
                    isAnimationActive={false}
                    className="cursor-pointer focus:outline-none"
                    onMouseEnter={(_, idx) => {
                      const s = slices[idx];
                      if (s) setHoveredId(s.id);
                    }}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={(entry) => {
                      const payload = (entry?.payload ?? entry) as
                        | DonutSlice
                        | undefined;
                      if (
                        payload?.id &&
                        payload.id !== OTHER_SLICE_ID &&
                        payload.name
                      ) {
                        handleRowOrSliceClick({
                          id: payload.id,
                          name: payload.name,
                        });
                      }
                    }}
                  >
                    {slices.map((entry) => {
                      const dimmed =
                        activeSliceId !== null && activeSliceId !== entry.id;
                      return (
                        <Cell
                          key={entry.id}
                          fill={entry.color}
                          fillOpacity={dimmed ? 0.25 : 1}
                          style={{
                            transition: "fill-opacity 150ms ease",
                            outline: "none",
                          }}
                        />
                      );
                    })}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>

              {/* Center Readout (Default: Total Spending, Hover: Focused Slice/Row) */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-16 text-center">
                <div className="line-clamp-2 max-w-[190px] text-xs font-medium text-slate-500 sm:text-sm">
                  {centerDisplay.title}
                </div>
                <div
                  data-money="true"
                  className="mt-1 text-xl font-bold tracking-tight tabular-nums text-slate-900 sm:text-2xl"
                >
                  {formatMoney(centerDisplay.amount, plan)}
                </div>
                {centerDisplay.subtitle && (
                  <div className="mt-1 text-xs font-medium text-slate-500">
                    {centerDisplay.subtitle}
                  </div>
                )}
              </div>
            </div>
            </>
          )}

          {/* Subtle footer summary */}
          {topRow && (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <div className="flex items-center gap-2 truncate">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor:
                      rowColorById.get(topRow.id) ?? CHART_COLORS[0],
                  }}
                />
                <span className="truncate">
                  Top:{" "}
                  <strong className="font-semibold text-slate-800">
                    {topRow.name}
                  </strong>{" "}
                  <span data-money="true" className="tabular-nums">
                    {formatMoney(BigInt(topRow.totalMilliunits), plan)}
                  </span>{" "}
                  ({formatShortPct(topRow.percentage)})
                </span>
              </div>
              <span className="text-[11px] text-slate-400">
                {isTopLevelGroups
                  ? "Click any group to drill into its categories"
                  : "Click any slice or item to inspect transactions"}
              </span>
            </div>
          )}
        </div>

        {/* Right: Proportional Bar Breakdown Card */}
        <div className="flex flex-col rounded-3xl border border-slate-200/80 bg-white shadow-2xs sm:rounded-2xl lg:col-span-5 lg:max-h-[540px]">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5 text-xs font-semibold text-slate-500">
            <span className="truncate">
              {selectedGroup
                ? selectedGroup.name
                : isTopLevelGroups
                  ? "Groups"
                  : "Categories"}
            </span>
            <div className="flex shrink-0 items-center gap-3">
              {selectedGroup && onDrilldown && (
                <button
                  type="button"
                  onClick={() =>
                    onDrilldown({
                      title: selectedGroup.name,
                      subtitle: "Spending Breakdown — Category Group",
                      filterGroupId: selectedGroup.id,
                      kind: "expense",
                    })
                  }
                  className="font-semibold text-teal-700 hover:underline"
                >
                  View txns
                </button>
              )}
              <span>Total Spending</span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 py-2">
            {rows.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                No spending recorded.
              </div>
            ) : (
              <div className="space-y-0.5">
                {rows.map((r) => {
                  const color = rowColorById.get(r.id) ?? OTHER_SLICE_COLOR;
                  const isRowHighlighted =
                    hoveredId === r.id ||
                    (hoveredId === OTHER_SLICE_ID && otherMemberIds.has(r.id));
                  const barPct = Math.min(100, Math.max(0, r.percentage));

                  return (
                    <button
                      key={r.id}
                      type="button"
                      onMouseEnter={() => setHoveredId(r.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={() => handleRowOrSliceClick(r)}
                      className={`group flex w-full flex-col gap-1.5 rounded-xl px-3 py-2.5 text-left transition ${
                        isRowHighlighted
                          ? "bg-teal-50/90"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span
                          className={`flex min-w-0 items-center gap-1 truncate text-sm font-medium transition ${
                            isRowHighlighted
                              ? "text-teal-700"
                              : "text-slate-900 group-hover:text-teal-700"
                          }`}
                        >
                          <span className="truncate">{r.name}</span>
                          {isTopLevelGroups && (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-teal-600" />
                          )}
                        </span>
                        <span
                          data-money="true"
                          className={`shrink-0 text-sm font-semibold tabular-nums transition ${
                            isRowHighlighted
                              ? "text-teal-700"
                              : "text-slate-900"
                          }`}
                        >
                          {formatMoney(BigInt(r.totalMilliunits), plan)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <div
                            className="h-2.5 shrink-0 rounded-sm transition-all"
                            style={{
                              width:
                                barPct < 1.5
                                  ? "4px"
                                  : `min(calc(100% - 3rem), ${barPct.toFixed(1)}%)`,
                              backgroundColor: color,
                            }}
                          />
                          <span
                            className={`shrink-0 text-xs font-medium tabular-nums ${
                              isRowHighlighted
                                ? "text-teal-700"
                                : "text-slate-500"
                            }`}
                          >
                            {formatShortPct(r.percentage)}
                          </span>
                        </div>
                        <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                          {r.transactionCount}{" "}
                          {r.transactionCount === 1 ? "txn" : "txns"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {data.positiveInflowCategories.length > 0 && (
            <div className="border-t border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() => setShowPositive((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700"
              >
                {showPositive ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                Positive Inflow Categories (
                {data.positiveInflowCategories.length})
              </button>
              {showPositive && (
                <div className="mt-2 max-h-32 space-y-1 overflow-y-auto text-xs">
                  {data.positiveInflowCategories.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() =>
                        onDrilldown?.({
                          title: c.name,
                          subtitle: "Positive Inflow Category",
                          filterCategoryId: c.id,
                          kind: "expense",
                          registerSearchTerm: `category:"${c.name}"`,
                        })
                      }
                      className="flex w-full justify-between rounded-lg bg-emerald-50/70 px-3 py-1.5 text-left transition hover:bg-emerald-100/70"
                    >
                      <span className="truncate font-medium text-emerald-900">
                        {c.name}
                      </span>
                      <span
                        data-money="true"
                        className="shrink-0 font-semibold tabular-nums text-emerald-700"
                      >
                        +{formatMoney(BigInt(c.totalMilliunits), plan)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Compact Secondary Insights Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Avg Monthly Spending
          </div>
          <div
            data-money="true"
            className="mt-1 text-lg font-bold tabular-nums text-slate-900"
          >
            {formatMoney(BigInt(data.averageMonthlySpending), plan)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Avg Daily Spending
          </div>
          <div
            data-money="true"
            className="mt-1 text-lg font-bold tabular-nums text-slate-900"
          >
            {formatMoney(BigInt(data.averageDailySpending), plan)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Most Frequent
          </div>
          <div className="mt-1 truncate text-base font-bold text-slate-900">
            {data.mostFrequentCategory
              ? data.mostFrequentCategory.name
              : "—"}
          </div>
          {data.mostFrequentCategory && (
            <div className="text-xs text-slate-500">
              {data.mostFrequentCategory.count} transactions
            </div>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Largest Outflow
          </div>
          <div
            data-money="true"
            className="mt-1 text-base font-bold tabular-nums text-slate-900"
          >
            {data.largestOutflow
              ? formatMoney(BigInt(data.largestOutflow.amount), plan)
              : "—"}
          </div>
          {data.largestOutflow && (
            <div className="truncate text-xs text-slate-500">
              {largestOutflowLabel} •{" "}
              {formatDate(data.largestOutflow.date, plan.dateFormat)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
