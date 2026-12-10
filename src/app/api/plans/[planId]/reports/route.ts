import { NextResponse } from "next/server";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, HttpError, jsonOk } from "@/lib/http";
import {
  addMonths,
  currentMonthKey,
  formatMoney,
  todayIsoDate,
} from "@/domain/formatting";
import { toCsv, type BufferingLookback } from "@/domain/reports-engine";
import {
  getAgeOfMoneyReport,
  getDaysOfBufferingReport,
  getFinancialHealthReport,
  getIncomeVsExpenseReport,
  getNetWorthReport,
  getReportDrilldown,
  getSpendingBreakdownReport,
  getSpendingTrendsReport,
} from "@/server/services/report.service";

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    const { plan } = await requirePlanAccess(user.id, planId);

    const url = new URL(request.url);
    const type = url.searchParams.get("type") ?? "spending-breakdown";
    const format = url.searchParams.get("format");
    const allDates = url.searchParams.get("allDates") === "true";
    const accountIdsParam = url.searchParams.get("accountIds");
    const categoryIdsParam = url.searchParams.get("categoryIds");
    const accountIds =
      accountIdsParam !== null
        ? accountIdsParam.split(",").filter(Boolean)
        : undefined;
    const categoryIds =
      categoryIdsParam !== null
        ? categoryIdsParam.split(",").filter(Boolean)
        : undefined;

    const curMonth = currentMonthKey();
    const fmtOpts = {
      currencyCode: plan.currencyCode,
      currencyPlacement: plan.currencyPlacement,
      numberFormat: plan.numberFormat,
    };

    if (type === "drilldown") {
      const kindParam = url.searchParams.get("kind");
      const kind: "expense" | "income" | "all" =
        kindParam === "income" || kindParam === "all" ? kindParam : "expense";
      const drilldown = await getReportDrilldown(planId, {
        startDate: url.searchParams.get("startDate") ?? undefined,
        endDate: url.searchParams.get("endDate") ?? undefined,
        allDates,
        accountIds,
        categoryIds,
        filterCategoryId: url.searchParams.get("filterCategoryId") ?? undefined,
        filterGroupId: url.searchParams.get("filterGroupId") ?? undefined,
        filterPayeeId: url.searchParams.get("filterPayeeId") ?? undefined,
        kind,
      });
      return jsonOk({ drilldown });
    }

    if (type === "spending-breakdown") {
      const startDate =
        url.searchParams.get("startDate") ?? `${addMonths(curMonth, -2)}-01`;
      const endDate = url.searchParams.get("endDate") ?? todayIsoDate();
      const report = await getSpendingBreakdownReport(planId, {
        startDate,
        endDate,
        allDates,
        accountIds,
        categoryIds,
      });

      if (format === "csv") {
        const csv = toCsv(
          ["Category", "Group", "Total Spending", "Share (%)", "Transactions"],
          report.byCategory.map((r) => [
            r.name,
            r.groupName ?? "",
            formatMoney(BigInt(r.totalMilliunits), fmtOpts),
            `${r.percentage.toFixed(2)}%`,
            r.transactionCount,
          ]),
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="spending-breakdown-${report.resolvedStartDate}-to-${report.resolvedEndDate}.csv"`,
          },
        });
      }
      return jsonOk({ report });
    }

    if (type === "spending-trends") {
      const startMonth =
        url.searchParams.get("startMonth") ?? addMonths(curMonth, -5);
      const endMonth = url.searchParams.get("endMonth") ?? curMonth;
      const report = await getSpendingTrendsReport(planId, {
        startMonth,
        endMonth,
        allDates,
        accountIds,
        categoryIds,
      });

      if (format === "csv") {
        const csv = toCsv(
          ["Month", "Total Spending", "Compared to Average", "Delta (%)"],
          report.months.map((m) => [
            m.monthKey,
            formatMoney(BigInt(m.totalSpending), fmtOpts),
            formatMoney(BigInt(m.deltaFromAverage), fmtOpts),
            m.deltaPct !== null ? `${m.deltaPct.toFixed(2)}%` : "",
          ]),
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="spending-trends-${report.resolvedStartMonth}-to-${report.resolvedEndMonth}.csv"`,
          },
        });
      }
      return jsonOk({ report });
    }

    if (type === "net-worth") {
      const startMonth =
        url.searchParams.get("startMonth") ?? addMonths(curMonth, -5);
      const endMonth = url.searchParams.get("endMonth") ?? curMonth;
      const report = await getNetWorthReport(planId, {
        startMonth,
        endMonth,
        allDates,
        accountIds,
      });

      if (format === "csv") {
        const csv = toCsv(
          ["Month", "Assets", "Debts", "Net Worth", "Monthly Change"],
          report.months.map((m) => [
            m.monthKey,
            formatMoney(BigInt(m.assets), fmtOpts),
            formatMoney(BigInt(m.debts), fmtOpts),
            formatMoney(BigInt(m.netWorth), fmtOpts),
            formatMoney(BigInt(m.monthlyChange), fmtOpts),
          ]),
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="net-worth-${report.resolvedStartMonth}-to-${report.resolvedEndMonth}.csv"`,
          },
        });
      }
      return jsonOk({ report });
    }

    if (type === "income-expense") {
      const startMonth =
        url.searchParams.get("startMonth") ?? addMonths(curMonth, -5);
      const endMonth = url.searchParams.get("endMonth") ?? curMonth;
      const report = await getIncomeVsExpenseReport(planId, {
        startMonth,
        endMonth,
        allDates,
        accountIds,
        categoryIds,
      });

      if (format === "csv") {
        const headers = ["Section", "Item", ...report.months, "Average", "Total"];
        const rows: Array<Array<string | number>> = [];
        for (const r of report.incomeRows) {
          rows.push([
            "Income",
            r.name,
            ...report.months.map((m) =>
              formatMoney(BigInt(r.byMonth[m] ?? "0"), fmtOpts),
            ),
            formatMoney(BigInt(r.average), fmtOpts),
            formatMoney(BigInt(r.total), fmtOpts),
          ]);
        }
        rows.push([
          "Income",
          "Total Income",
          ...report.months.map((m) =>
            formatMoney(BigInt(report.totalIncome.byMonth[m] ?? "0"), fmtOpts),
          ),
          formatMoney(BigInt(report.totalIncome.average), fmtOpts),
          formatMoney(BigInt(report.totalIncome.total), fmtOpts),
        ]);
        for (const g of report.expenseGroups) {
          for (const c of g.categories) {
            rows.push([
              g.name,
              c.name,
              ...report.months.map((m) =>
                formatMoney(BigInt(c.byMonth[m] ?? "0"), fmtOpts),
              ),
              formatMoney(BigInt(c.average), fmtOpts),
              formatMoney(BigInt(c.total), fmtOpts),
            ]);
          }
        }
        rows.push([
          "Summary",
          "Net Income",
          ...report.months.map((m) =>
            formatMoney(BigInt(report.netIncome.byMonth[m] ?? "0"), fmtOpts),
          ),
          formatMoney(BigInt(report.netIncome.average), fmtOpts),
          formatMoney(BigInt(report.netIncome.total), fmtOpts),
        ]);

        const csv = toCsv(headers, rows);
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="income-vs-expense-${report.resolvedStartMonth}-to-${report.resolvedEndMonth}.csv"`,
          },
        });
      }
      return jsonOk({ report });
    }

    if (type === "age-of-money") {
      const rangeParam = Number(url.searchParams.get("rangeMonths") ?? "6");
      const rangeMonths: 6 | 12 | 24 =
        rangeParam === 24 ? 24 : rangeParam === 12 ? 12 : 6;
      const lookbackParam = url.searchParams.get("lookback") ?? "6M";
      const lookback: BufferingLookback =
        lookbackParam === "3M" ||
        lookbackParam === "6M" ||
        lookbackParam === "12M" ||
        lookbackParam === "all"
          ? lookbackParam
          : "6M";

      const [report, daysOfBuffering] = await Promise.all([
        getAgeOfMoneyReport(planId, {
          endMonth: curMonth,
          rangeMonths,
        }),
        getDaysOfBufferingReport(planId, {
          lookback,
          rangeMonths,
          accountIds,
        }),
      ]);

      if (format === "csv") {
        const dobByMonth = new Map(
          daysOfBuffering.points.map((p) => [p.monthKey, p.daysOfBuffering]),
        );
        const csv = toCsv(
          ["Month", "Age of Money (Days)", `Days of Buffering (${lookback})`],
          report.points.map((p) => [
            p.monthKey,
            p.ageDays,
            dobByMonth.get(p.monthKey) ?? "",
          ]),
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="age-of-money-and-buffering-${rangeMonths}m.csv"`,
          },
        });
      }
      return jsonOk({ report, daysOfBuffering });
    }

    if (type === "days-of-buffering") {
      const rangeParam = Number(url.searchParams.get("rangeMonths") ?? "12");
      const rangeMonths: 6 | 12 | 24 =
        rangeParam === 24 ? 24 : rangeParam === 6 ? 6 : 12;
      const lookbackParam = url.searchParams.get("lookback") ?? "6M";
      const lookback: BufferingLookback =
        lookbackParam === "3M" ||
        lookbackParam === "6M" ||
        lookbackParam === "12M" ||
        lookbackParam === "all"
          ? lookbackParam
          : "6M";
      const report = await getDaysOfBufferingReport(planId, {
        lookback,
        rangeMonths,
        accountIds,
      });
      return jsonOk({ report });
    }

    if (type === "financial-health") {
      const targetMonth = url.searchParams.get("targetMonth") ?? curMonth;
      const essentialParam = url.searchParams.get("essentialCategoryIds");
      const emergencyParam = url.searchParams.get("emergencyAccountIds");
      const essentialCategoryIds =
        essentialParam !== null
          ? essentialParam.split(",").filter(Boolean)
          : undefined;
      const emergencyAccountIds =
        emergencyParam !== null
          ? emergencyParam.split(",").filter(Boolean)
          : undefined;

      const report = await getFinancialHealthReport(planId, {
        targetMonth,
        essentialCategoryIds,
        emergencyAccountIds,
        accountIds,
      });

      if (format === "csv") {
        const csv = toCsv(
          ["Month", "Income", "Spending", "Net Savings", "Savings Rate (%)"],
          report.monthlySavingsSeries.map((p) => [
            p.monthKey,
            formatMoney(BigInt(p.income), fmtOpts),
            formatMoney(BigInt(p.spending), fmtOpts),
            formatMoney(BigInt(p.netSavings), fmtOpts),
            p.savingsRatePct === null ? "" : `${p.savingsRatePct.toFixed(1)}%`,
          ]),
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="financial-health-${report.targetMonth}.csv"`,
          },
        });
      }
      return jsonOk({ report });
    }

    throw new HttpError(400, `Unknown report type: "${type}"`);
  } catch (err) {
    return handleRouteError(err);
  }
}
