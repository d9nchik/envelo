"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import { formatMoney, formatMonthShort } from "@/domain/formatting";
import type { ReportDrilldownRequest } from "./ReportDrilldownModal";

interface PnlRowDTO {
  id: string;
  name: string;
  byMonth: Record<string, string>;
  average: string;
  total: string;
}

export interface IncomeVsExpenseDTO {
  resolvedStartMonth?: string;
  resolvedEndMonth?: string;
  months: string[];
  incomeRows: PnlRowDTO[];
  totalIncome: PnlRowDTO;
  expenseGroups: Array<PnlRowDTO & { categories: PnlRowDTO[] }>;
  totalExpense: PnlRowDTO;
  netIncome: PnlRowDTO;
}

function monthEndIso(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
}

type DrilldownTrigger = (
  req: Omit<ReportDrilldownRequest, "accountIds" | "categoryIds" | "allDates">,
) => void;

export function IncomeVsExpenseView({
  plan,
  data,
  onDrilldown,
}: {
  plan: PlanDTO;
  data: IncomeVsExpenseDTO;
  onDrilldown?: DrilldownTrigger;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const expandAll = () => setCollapsed({});
  const collapseAll = () => {
    const next: Record<string, boolean> = {};
    for (const grp of data.expenseGroups) next[grp.id] = true;
    setCollapsed(next);
  };

  const monthRange = (monthKey?: string) => {
    if (monthKey) {
      return {
        startDate: `${monthKey}-01`,
        endDate: monthEndIso(monthKey),
      };
    }
    const first = data.months[0];
    const last = data.months[data.months.length - 1];
    if (first && last) {
      return {
        startDate: `${first}-01`,
        endDate: monthEndIso(last),
      };
    }
    return {};
  };

  const renderClickableAmount = (
    rawVal: string,
    onClick?: () => void,
    extraClass = "",
  ) => {
    const val = BigInt(rawVal);
    if (!onClick || val === 0n) {
      return (
        <span data-money="true" className={extraClass}>
          {formatMoney(val, plan)}
        </span>
      );
    }
    return (
      <button
        type="button"
        data-money="true"
        onClick={onClick}
        className={`cursor-pointer underline-offset-2 hover:text-teal-700 hover:underline ${extraClass}`}
      >
        {formatMoney(val, plan)}
      </button>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-slate-500">
          Click any non-zero cell to inspect underlying transactions
        </span>
        {data.expenseGroups.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={expandAll}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
            >
              Expand All
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
            >
              Collapse All
            </button>
          </div>
        )}
      </div>

      <div className="max-h-[65dvh] overflow-auto rounded-2xl border border-slate-200 bg-white shadow-xs lg:max-h-[calc(100vh-16rem)]">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-20 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <tr className="border-b border-slate-200">
              <th className="sticky left-0 z-30 min-w-[135px] bg-slate-50 px-2.5 py-3 sm:min-w-[200px] sm:px-4">
                Category / Payee
              </th>
              {data.months.map((m) => (
                <th key={m} className="min-w-[92px] px-2.5 py-3 text-right sm:min-w-[105px] sm:px-3">
                  {formatMonthShort(m)}
                </th>
              ))}
              <th className="min-w-[96px] border-l border-slate-200 px-2.5 py-3 text-right sm:min-w-[110px] sm:px-3">
                Average
              </th>
              <th className="min-w-[96px] px-3 py-3 text-right sm:min-w-[110px] sm:px-4">Total</th>
            </tr>
          </thead>

          <tbody>
            {/* Income Section */}
            <tr className="border-b border-slate-200 bg-emerald-50/70 font-bold text-emerald-900">
              <td
                colSpan={data.months.length + 3}
                className="px-4 py-2 text-[11px] uppercase tracking-wider"
              >
                Income
              </td>
            </tr>
            {data.incomeRows.length === 0 ? (
              <tr className="border-b border-slate-100 text-slate-400">
                <td
                  colSpan={data.months.length + 3}
                  className="px-6 py-2.5 italic"
                >
                  No income inflows in selected range
                </td>
              </tr>
            ) : (
              data.incomeRows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-slate-100 hover:bg-slate-50"
                >
                  <td className="sticky left-0 z-10 bg-white px-6 py-2 font-medium text-slate-800">
                    {row.name}
                  </td>
                  {data.months.map((m) => (
                    <td
                      key={m}
                      className="px-3 py-2 text-right tabular-nums text-slate-700"
                    >
                      {renderClickableAmount(
                        row.byMonth[m] ?? "0",
                        onDrilldown
                          ? () =>
                              onDrilldown({
                                title: `${row.name} — ${formatMonthShort(m)}`,
                                subtitle: "Income v Expense — Income",
                                ...monthRange(m),
                                filterPayeeId: row.id,
                                kind: "income",
                                registerSearchTerm:
                                  row.id !== "__unknown_payee__"
                                    ? `payee:"${row.name}"`
                                    : undefined,
                              })
                          : undefined,
                      )}
                    </td>
                  ))}
                  <td
                    data-money="true"
                    className="border-l border-slate-100 px-3 py-2 text-right tabular-nums text-slate-700"
                  >
                    {formatMoney(BigInt(row.average), plan)}
                  </td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums text-emerald-700">
                    {renderClickableAmount(
                      row.total,
                      onDrilldown
                        ? () =>
                            onDrilldown({
                              title: `${row.name} — Total Income`,
                              subtitle: "Income v Expense — Income",
                              ...monthRange(),
                              filterPayeeId: row.id,
                              kind: "income",
                              registerSearchTerm:
                                row.id !== "__unknown_payee__"
                                  ? `payee:"${row.name}"`
                                  : undefined,
                            })
                        : undefined,
                    )}
                  </td>
                </tr>
              ))
            )}
            <tr className="border-b-2 border-slate-200 bg-slate-50/90 font-bold text-slate-900">
              <td className="sticky left-0 z-10 bg-slate-50 px-4 py-2.5">
                Total Income
              </td>
              {data.months.map((m) => (
                <td
                  key={m}
                  className="px-3 py-2.5 text-right tabular-nums text-emerald-700"
                >
                  {renderClickableAmount(
                    data.totalIncome.byMonth[m] ?? "0",
                    onDrilldown
                      ? () =>
                          onDrilldown({
                            title: `Total Income — ${formatMonthShort(m)}`,
                            subtitle: "Income v Expense",
                            ...monthRange(m),
                            kind: "income",
                          })
                      : undefined,
                  )}
                </td>
              ))}
              <td
                data-money="true"
                className="border-l border-slate-200 px-3 py-2.5 text-right tabular-nums"
              >
                {formatMoney(BigInt(data.totalIncome.average), plan)}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">
                {renderClickableAmount(
                  data.totalIncome.total,
                  onDrilldown
                    ? () =>
                        onDrilldown({
                          title: "Total Income",
                          subtitle: "Income v Expense",
                          ...monthRange(),
                          kind: "income",
                        })
                    : undefined,
                )}
              </td>
            </tr>

            {/* Expense Section */}
            <tr className="border-b border-slate-200 bg-rose-50/60 font-bold text-rose-900">
              <td
                colSpan={data.months.length + 3}
                className="px-4 py-2 text-[11px] uppercase tracking-wider"
              >
                Expenses
              </td>
            </tr>
            {data.expenseGroups.map((grp) => {
              const isCollapsed = collapsed[grp.id] ?? false;
              return (
                <React.Fragment key={grp.id}>
                  <tr className="border-b border-slate-200 bg-slate-100/70 font-semibold text-slate-900">
                    <td className="sticky left-0 z-10 bg-slate-100 px-4 py-2">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsed((prev) => ({
                            ...prev,
                            [grp.id]: !isCollapsed,
                          }))
                        }
                        className="inline-flex items-center gap-1"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        {grp.name}
                      </button>
                    </td>
                    {data.months.map((m) => (
                      <td
                        key={m}
                        className="px-3 py-2 text-right tabular-nums"
                      >
                        {renderClickableAmount(
                          grp.byMonth[m] ?? "0",
                          onDrilldown
                            ? () =>
                                onDrilldown({
                                  title: `${grp.name} — ${formatMonthShort(m)}`,
                                  subtitle: "Income v Expense — Category Group",
                                  ...monthRange(m),
                                  filterGroupId: grp.id,
                                  kind: "expense",
                                })
                            : undefined,
                        )}
                      </td>
                    ))}
                    <td
                      data-money="true"
                      className="border-l border-slate-200 px-3 py-2 text-right tabular-nums"
                    >
                      {formatMoney(BigInt(grp.average), plan)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {renderClickableAmount(
                        grp.total,
                        onDrilldown
                          ? () =>
                              onDrilldown({
                                title: `${grp.name} — Total`,
                                subtitle: "Income v Expense — Category Group",
                                ...monthRange(),
                                filterGroupId: grp.id,
                                kind: "expense",
                              })
                          : undefined,
                      )}
                    </td>
                  </tr>

                  {!isCollapsed &&
                    grp.categories.map((cat) => (
                      <tr
                        key={cat.id}
                        className="border-b border-slate-100 hover:bg-slate-50"
                      >
                        <td className="sticky left-0 z-10 bg-white px-8 py-2 text-slate-700">
                          {cat.name}
                        </td>
                        {data.months.map((m) => (
                          <td
                            key={m}
                            className="px-3 py-2 text-right tabular-nums text-slate-600"
                          >
                            {renderClickableAmount(
                              cat.byMonth[m] ?? "0",
                              onDrilldown
                                ? () =>
                                    onDrilldown({
                                      title: `${cat.name} — ${formatMonthShort(m)}`,
                                      subtitle: "Income v Expense — Category",
                                      ...monthRange(m),
                                      filterCategoryId: cat.id,
                                      kind: "expense",
                                      registerSearchTerm: `category:"${cat.name}"`,
                                    })
                                : undefined,
                            )}
                          </td>
                        ))}
                        <td
                          data-money="true"
                          className="border-l border-slate-100 px-3 py-2 text-right tabular-nums text-slate-600"
                        >
                          {formatMoney(BigInt(cat.average), plan)}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums text-slate-800">
                          {renderClickableAmount(
                            cat.total,
                            onDrilldown
                              ? () =>
                                  onDrilldown({
                                    title: `${cat.name} — Total`,
                                    subtitle: "Income v Expense — Category",
                                    ...monthRange(),
                                    filterCategoryId: cat.id,
                                    kind: "expense",
                                    registerSearchTerm: `category:"${cat.name}"`,
                                  })
                              : undefined,
                          )}
                        </td>
                      </tr>
                    ))}
                </React.Fragment>
              );
            })}

            <tr className="border-b-2 border-slate-300 bg-slate-50 font-bold text-slate-900">
              <td className="sticky left-0 z-10 bg-slate-50 px-4 py-2.5">
                Total Expense
              </td>
              {data.months.map((m) => (
                <td key={m} className="px-3 py-2.5 text-right tabular-nums">
                  {renderClickableAmount(
                    data.totalExpense.byMonth[m] ?? "0",
                    onDrilldown
                      ? () =>
                          onDrilldown({
                            title: `Total Expense — ${formatMonthShort(m)}`,
                            subtitle: "Income v Expense",
                            ...monthRange(m),
                            kind: "expense",
                          })
                      : undefined,
                  )}
                </td>
              ))}
              <td
                data-money="true"
                className="border-l border-slate-200 px-3 py-2.5 text-right tabular-nums"
              >
                {formatMoney(BigInt(data.totalExpense.average), plan)}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {renderClickableAmount(
                  data.totalExpense.total,
                  onDrilldown
                    ? () =>
                        onDrilldown({
                          title: "Total Expense",
                          subtitle: "Income v Expense",
                          ...monthRange(),
                          kind: "expense",
                        })
                    : undefined,
                )}
              </td>
            </tr>

            {/* Net Income Row */}
            <tr className="bg-slate-900 font-bold text-white">
              <td className="sticky left-0 z-10 bg-slate-900 px-4 py-3">
                Net Income
              </td>
              {data.months.map((m) => {
                const val = BigInt(data.netIncome.byMonth[m] ?? "0");
                return (
                  <td
                    key={m}
                    data-money="true"
                    className={`px-3 py-3 text-right tabular-nums ${
                      val >= 0n ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {formatMoney(val, plan)}
                  </td>
                );
              })}
              <td
                data-money="true"
                className="border-l border-slate-700 px-3 py-3 text-right tabular-nums"
              >
                {formatMoney(BigInt(data.netIncome.average), plan)}
              </td>
              <td
                data-money="true"
                className={`px-4 py-3 text-right tabular-nums ${
                  BigInt(data.netIncome.total) >= 0n
                    ? "text-emerald-300"
                    : "text-rose-300"
                }`}
              >
                {formatMoney(BigInt(data.netIncome.total), plan)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
