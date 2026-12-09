"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import { formatMoney, formatMonthShort } from "@/domain/formatting";

interface PnlRowDTO {
  id: string;
  name: string;
  byMonth: Record<string, string>;
  average: string;
  total: string;
}

export interface IncomeVsExpenseDTO {
  months: string[];
  incomeRows: PnlRowDTO[];
  totalIncome: PnlRowDTO;
  expenseGroups: Array<PnlRowDTO & { categories: PnlRowDTO[] }>;
  totalExpense: PnlRowDTO;
  netIncome: PnlRowDTO;
}

export function IncomeVsExpenseView({
  plan,
  data,
}: {
  plan: PlanDTO;
  data: IncomeVsExpenseDTO;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
      <table className="w-full border-collapse text-left text-xs">
        <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <tr className="border-b border-slate-200">
            <th className="sticky left-0 z-10 min-w-[200px] bg-slate-50 px-4 py-3">
              Category / Payee
            </th>
            {data.months.map((m) => (
              <th key={m} className="min-w-[105px] px-3 py-3 text-right">
                {formatMonthShort(m)}
              </th>
            ))}
            <th className="min-w-[110px] border-l border-slate-200 px-3 py-3 text-right">
              Average
            </th>
            <th className="min-w-[110px] px-4 py-3 text-right">Total</th>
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
              <td colSpan={data.months.length + 3} className="px-6 py-2.5 italic">
                No income inflows in selected range
              </td>
            </tr>
          ) : (
            data.incomeRows.map((row) => (
              <tr
                key={row.id}
                className="border-b border-slate-100 hover:bg-slate-50"
              >
                <td className="sticky left-0 bg-white px-6 py-2 font-medium text-slate-800">
                  {row.name}
                </td>
                {data.months.map((m) => (
                  <td
                    key={m}
                    data-money="true"
                    className="px-3 py-2 text-right tabular-nums text-slate-700"
                  >
                    {formatMoney(BigInt(row.byMonth[m] ?? "0"), plan)}
                  </td>
                ))}
                <td
                  data-money="true"
                  className="border-l border-slate-100 px-3 py-2 text-right tabular-nums text-slate-700"
                >
                  {formatMoney(BigInt(row.average), plan)}
                </td>
                <td
                  data-money="true"
                  className="px-4 py-2 text-right font-semibold tabular-nums text-emerald-700"
                >
                  {formatMoney(BigInt(row.total), plan)}
                </td>
              </tr>
            ))
          )}
          <tr className="border-b-2 border-slate-200 bg-slate-50/90 font-bold text-slate-900">
            <td className="sticky left-0 bg-slate-50 px-4 py-2.5">
              Total Income
            </td>
            {data.months.map((m) => (
              <td
                key={m}
                data-money="true"
                className="px-3 py-2.5 text-right tabular-nums text-emerald-700"
              >
                {formatMoney(BigInt(data.totalIncome.byMonth[m] ?? "0"), plan)}
              </td>
            ))}
            <td
              data-money="true"
              className="border-l border-slate-200 px-3 py-2.5 text-right tabular-nums"
            >
              {formatMoney(BigInt(data.totalIncome.average), plan)}
            </td>
            <td
              data-money="true"
              className="px-4 py-2.5 text-right tabular-nums text-emerald-700"
            >
              {formatMoney(BigInt(data.totalIncome.total), plan)}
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
                  <td className="sticky left-0 bg-slate-100/90 px-4 py-2">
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
                      data-money="true"
                      className="px-3 py-2 text-right tabular-nums"
                    >
                      {formatMoney(BigInt(grp.byMonth[m] ?? "0"), plan)}
                    </td>
                  ))}
                  <td
                    data-money="true"
                    className="border-l border-slate-200 px-3 py-2 text-right tabular-nums"
                  >
                    {formatMoney(BigInt(grp.average), plan)}
                  </td>
                  <td
                    data-money="true"
                    className="px-4 py-2 text-right tabular-nums"
                  >
                    {formatMoney(BigInt(grp.total), plan)}
                  </td>
                </tr>

                {!isCollapsed &&
                  grp.categories.map((cat) => (
                    <tr
                      key={cat.id}
                      className="border-b border-slate-100 hover:bg-slate-50"
                    >
                      <td className="sticky left-0 bg-white px-8 py-2 text-slate-700">
                        {cat.name}
                      </td>
                      {data.months.map((m) => (
                        <td
                          key={m}
                          data-money="true"
                          className="px-3 py-2 text-right tabular-nums text-slate-600"
                        >
                          {formatMoney(BigInt(cat.byMonth[m] ?? "0"), plan)}
                        </td>
                      ))}
                      <td
                        data-money="true"
                        className="border-l border-slate-100 px-3 py-2 text-right tabular-nums text-slate-600"
                      >
                        {formatMoney(BigInt(cat.average), plan)}
                      </td>
                      <td
                        data-money="true"
                        className="px-4 py-2 text-right tabular-nums text-slate-800"
                      >
                        {formatMoney(BigInt(cat.total), plan)}
                      </td>
                    </tr>
                  ))}
              </React.Fragment>
            );
          })}

          <tr className="border-b-2 border-slate-300 bg-slate-50 font-bold text-slate-900">
            <td className="sticky left-0 bg-slate-50 px-4 py-2.5">
              Total Expense
            </td>
            {data.months.map((m) => (
              <td
                key={m}
                data-money="true"
                className="px-3 py-2.5 text-right tabular-nums"
              >
                {formatMoney(BigInt(data.totalExpense.byMonth[m] ?? "0"), plan)}
              </td>
            ))}
            <td
              data-money="true"
              className="border-l border-slate-200 px-3 py-2.5 text-right tabular-nums"
            >
              {formatMoney(BigInt(data.totalExpense.average), plan)}
            </td>
            <td
              data-money="true"
              className="px-4 py-2.5 text-right tabular-nums"
            >
              {formatMoney(BigInt(data.totalExpense.total), plan)}
            </td>
          </tr>

          {/* Net Income Row */}
          <tr className="bg-slate-900 font-bold text-white">
            <td className="sticky left-0 bg-slate-900 px-4 py-3">Net Income</td>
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
  );
}
