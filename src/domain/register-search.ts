import { FLAG_COLORS, type FlagColor, type TransactionRowDTO } from "@/lib/types";
import type { AccountGroup } from "./budget-engine";
import { absBigInt, evaluateMoneyExpression } from "./milliunits";

export type RegisterSearchToken =
  | {
      kind: "is";
      value:
        | "uncleared"
        | "cleared"
        | "reconciled"
        | "unapproved"
        | "uncategorized"
        | "triage";
      raw: string;
    }
  | {
      kind: "amount";
      side: "outflow" | "inflow";
      op: "=" | ">=" | "<=";
      milliunits: bigint;
      raw: string;
    }
  | {
      kind: "field";
      field: "payee" | "category" | "memo" | "account" | "flag";
      value: string;
      raw: string;
    }
  | {
      kind: "income";
      monthKey: string; // YYYY-MM
      raw: string;
    }
  | {
      kind: "date";
      op: "on" | "before" | "after";
      isoDate: string; // YYYY-MM-DD
      raw: string;
    }
  | {
      kind: "text";
      value: string;
      raw: string;
    };

export interface RegisterSearchMatchContext {
  flagLabels?: Record<FlagColor, string>;
  rtaCategoryId?: string | null;
  accountOnBudgetById?: Map<string, boolean>;
}

const MONTH_NAMES: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

/**
 * Splits a search query into raw tokens while keeping quoted phrases (including
 * operator values like `payee:"Coffee Shop"` or `income:"March 2026"`) together.
 */
export function tokenizeSearchQuery(input: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (ch === '"') {
      inQuotes = !inQuotes;
      cur += ch;
    } else if (!inQuotes && /\s/.test(ch)) {
      if (cur.trim()) {
        tokens.push(cur.trim());
        cur = "";
      }
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) tokens.push(cur.trim());
  return tokens;
}

function unquote(val: string): string {
  const trimmed = val.trim();
  if (
    trimmed.length >= 2 &&
    trimmed.startsWith('"') &&
    trimmed.endsWith('"')
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function parseMonthSpec(raw: string): string | null {
  const cleaned = unquote(raw).trim();
  if (/^\d{4}-\d{2}$/.test(cleaned)) return cleaned;
  const m = /^([a-zA-Z]+)\s+(\d{4})$/.exec(cleaned);
  if (m) {
    const mm = MONTH_NAMES[m[1]!.toLowerCase()];
    if (mm) return `${m[2]}-${mm}`;
  }
  const m2 = /^(\d{4})\s+([a-zA-Z]+)$/.exec(cleaned);
  if (m2) {
    const mm = MONTH_NAMES[m2[2]!.toLowerCase()];
    if (mm) return `${m2[1]}-${mm}`;
  }
  return null;
}

export function parseDateSpec(raw: string): string | null {
  const cleaned = unquote(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned;
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cleaned);
  if (slash) {
    const p1 = Number(slash[1]);
    const p2 = Number(slash[2]);
    const y = slash[3]!;
    const month = p1 > 12 ? p2 : p1;
    const day = p1 > 12 ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}

function parseAmountOperand(raw: string): {
  op: "=" | ">=" | "<=";
  milliunits: bigint;
} | null {
  const cleaned = unquote(raw).trim();
  let op: "=" | ">=" | "<=" = "=";
  let rest = cleaned;
  if (cleaned.startsWith(">=")) {
    op = ">=";
    rest = cleaned.slice(2);
  } else if (cleaned.startsWith("<=")) {
    op = "<=";
    rest = cleaned.slice(2);
  } else if (cleaned.startsWith("=")) {
    op = "=";
    rest = cleaned.slice(1);
  }
  const stripped = rest
    .trim()
    .replaceAll("$", "")
    .replaceAll("€", "")
    .replaceAll("£", "")
    .replaceAll("₴", "")
    .replaceAll(",", "");
  if (!stripped || !/^\d+(\.\d{1,3})?$/.test(stripped)) return null;
  try {
    const milli = absBigInt(evaluateMoneyExpression(stripped, { decimals: 2 }));
    return { op, milliunits: milli };
  } catch {
    return null;
  }
}

export function parseRegisterSearchQuery(query: string): RegisterSearchToken[] {
  const rawTokens = tokenizeSearchQuery(query);
  const parsed: RegisterSearchToken[] = [];

  for (let i = 0; i < rawTokens.length; i++) {
    const raw = rawTokens[i]!;
    const colonIdx = raw.indexOf(":");
    if (colonIdx > 0) {
      const prefix = raw.slice(0, colonIdx).toLowerCase();
      let rhs = raw.slice(colonIdx + 1);

      // Handle unquoted multi-word `income:March 2026`
      if (
        prefix === "income" &&
        !rhs.startsWith('"') &&
        /^[a-zA-Z]+$/.test(rhs) &&
        i + 1 < rawTokens.length &&
        /^\d{4}$/.test(rawTokens[i + 1]!)
      ) {
        rhs = `${rhs} ${rawTokens[i + 1]!}`;
        i++;
      }

      const val = unquote(rhs);
      if (prefix === "is") {
        const lower = val.toLowerCase();
        if (
          lower === "uncleared" ||
          lower === "cleared" ||
          lower === "reconciled" ||
          lower === "unapproved" ||
          lower === "uncategorized" ||
          lower === "triage"
        ) {
          parsed.push({ kind: "is", value: lower, raw: `is:${lower}` });
          continue;
        }
      }

      if (prefix === "outflow" || prefix === "inflow") {
        const amt = parseAmountOperand(val);
        if (amt) {
          parsed.push({
            kind: "amount",
            side: prefix,
            op: amt.op,
            milliunits: amt.milliunits,
            raw,
          });
          continue;
        }
      }

      if (
        prefix === "payee" ||
        prefix === "category" ||
        prefix === "memo" ||
        prefix === "account" ||
        prefix === "flag"
      ) {
        if (val.trim()) {
          parsed.push({
            kind: "field",
            field: prefix,
            value: val.trim(),
            raw,
          });
          continue;
        }
      }

      if (prefix === "income") {
        const ym = parseMonthSpec(val);
        if (ym) {
          parsed.push({ kind: "income", monthKey: ym, raw: `income:"${val}"` });
          continue;
        }
      }

      if (prefix === "on" || prefix === "before" || prefix === "after") {
        const iso = parseDateSpec(val);
        if (iso) {
          parsed.push({ kind: "date", op: prefix, isoDate: iso, raw });
          continue;
        }
      }
    }

    const plain = unquote(raw).trim();
    if (plain) {
      parsed.push({ kind: "text", value: plain, raw });
    }
  }

  return parsed;
}

const CREDIT_SYSTEM_BALANCE_PAYEES = new Set([
  "Starting Balance",
  "Manual Balance Adjustment",
  "Reconciliation Balance Adjustment",
]);

/**
 * Credit Card / Line of Credit accounts intentionally store Starting Balance
 * and Manual Balance Adjustment rows with `categoryId = null` (FR-137).
 */
export function isSystemCreditBalanceRow(
  accountGroup: AccountGroup | undefined,
  payeeName: string | null | undefined,
): boolean {
  return (
    accountGroup === "credit" &&
    Boolean(payeeName && CREDIT_SYSTEM_BALANCE_PAYEES.has(payeeName))
  );
}

export function isTransactionUncategorized(
  row: TransactionRowDTO,
  accountOnBudgetById?: Map<string, boolean>,
): boolean {
  if (!row.accountOnBudget) return false;
  if (isSystemCreditBalanceRow(row.accountGroup, row.payeeName)) return false;
  if (row.isTransfer && row.transferAccountId) {
    const targetOnBudget = accountOnBudgetById?.get(row.transferAccountId);
    if (targetOnBudget) return false;
  }
  if (row.isSplit) {
    return row.subTransactions.some(
      (s) => !s.categoryId && !s.transferTransactionId,
    );
  }
  return !row.categoryId;
}

export function isTransactionTriage(
  row: TransactionRowDTO,
  accountOnBudgetById?: Map<string, boolean>,
): boolean {
  return !row.approved || isTransactionUncategorized(row, accountOnBudgetById);
}

function formatSearchableAmounts(milliunits: bigint): string[] {
  const abs = absBigInt(milliunits);
  const whole = abs / 1000n;
  const cents = Number((abs % 1000n) / 10n);
  const twoDec = `${whole.toString()}.${String(cents).padStart(2, "0")}`;
  const withCommas = `${Number(whole).toLocaleString("en-US")}.${String(cents).padStart(2, "0")}`;
  const variants = [twoDec, withCommas];
  if (cents === 0) {
    variants.push(whole.toString());
  } else if (cents % 10 === 0) {
    variants.push(`${whole.toString()}.${Math.floor(cents / 10)}`);
  }
  return variants;
}

function matchesToken(
  row: TransactionRowDTO,
  token: RegisterSearchToken,
  ctx: RegisterSearchMatchContext,
): boolean {
  const amt = BigInt(row.amountMilliunits);

  switch (token.kind) {
    case "is": {
      switch (token.value) {
        case "uncleared":
          return row.cleared === "uncleared";
        case "cleared":
          return row.cleared === "cleared";
        case "reconciled":
          return row.cleared === "reconciled";
        case "unapproved":
          return !row.approved;
        case "uncategorized":
          return isTransactionUncategorized(row, ctx.accountOnBudgetById);
        case "triage":
          return isTransactionTriage(row, ctx.accountOnBudgetById);
      }
    }
    case "amount": {
      const target = token.milliunits;
      const compare = (val: bigint): boolean => {
        if (token.op === "=") return val === target;
        if (token.op === ">=") return val >= target;
        return val <= target;
      };
      if (token.side === "outflow") {
        if (amt >= 0n) return false;
        return compare(absBigInt(amt));
      } else {
        if (amt <= 0n) return false;
        return compare(amt);
      }
    }
    case "field": {
      const needle = token.value.toLowerCase();
      switch (token.field) {
        case "payee": {
          const hay = [
            row.payeeName ?? "",
            ...row.subTransactions.map((s) => s.payeeName ?? ""),
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(needle);
        }
        case "category": {
          const hay = [
            row.categoryName ?? "",
            ...row.subTransactions.map((s) => s.categoryName ?? ""),
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(needle);
        }
        case "memo": {
          const hay = [
            row.memo,
            ...row.subTransactions.map((s) => s.memo),
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(needle);
        }
        case "account":
          return row.accountName.toLowerCase().includes(needle);
        case "flag": {
          if (!row.flagColor) return needle === "none";
          const label = ctx.flagLabels?.[row.flagColor]?.toLowerCase() ?? "";
          return (
            row.flagColor.toLowerCase() === needle ||
            row.flagColor.toLowerCase().includes(needle) ||
            (label !== "" && label.includes(needle))
          );
        }
      }
    }
    case "income": {
      if (!row.date.startsWith(token.monthKey)) return false;
      if (amt <= 0n) return false;
      if (ctx.rtaCategoryId) {
        if (row.isSplit) {
          return row.subTransactions.some(
            (s) =>
              s.categoryId === ctx.rtaCategoryId &&
              BigInt(s.amountMilliunits) > 0n,
          );
        }
        return row.categoryId === ctx.rtaCategoryId;
      }
      return (row.categoryName ?? "").toLowerCase().includes("ready to assign");
    }
    case "date": {
      if (token.op === "on") return row.date === token.isoDate;
      if (token.op === "before") return row.date < token.isoDate;
      return row.date > token.isoDate;
    }
    case "text": {
      const needle = token.value.toLowerCase();
      const normalizedNeedle = needle.replaceAll("$", "").replaceAll(",", "");
      const flagLabel = row.flagColor
        ? (ctx.flagLabels?.[row.flagColor] ?? "")
        : "";
      const amountStrings = [
        ...formatSearchableAmounts(amt),
        ...row.subTransactions.flatMap((s) =>
          formatSearchableAmounts(BigInt(s.amountMilliunits)),
        ),
      ];
      const hay = [
        row.accountName,
        row.date,
        row.payeeName ?? "",
        row.categoryName ?? "",
        row.memo,
        row.cleared,
        row.flagColor ?? "",
        flagLabel,
        ...amountStrings,
        ...row.subTransactions.flatMap((s) => [
          s.categoryName ?? "",
          s.payeeName ?? "",
          s.memo,
        ]),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(needle) || (normalizedNeedle !== needle && hay.includes(normalizedNeedle));
    }
  }
}

export function matchesRegisterSearch(
  row: TransactionRowDTO,
  tokens: RegisterSearchToken[],
  ctx: RegisterSearchMatchContext = {},
): boolean {
  if (tokens.length === 0) return true;
  return tokens.every((t) => matchesToken(row, t, ctx));
}

export interface SearchSuggestion {
  id: string;
  label: string;
  detail: string;
  token: string;
  group: "Status" | "Amount" | "Field" | "Flag" | "Date";
}

function quoteIfSpaces(v: string): string {
  return /\s/.test(v) ? `"${v}"` : v;
}

export function buildSearchSuggestions(
  draft: string,
  options: {
    payees: Array<{ name: string }>;
    categories: Array<{ name: string }>;
    accounts: Array<{ name: string }>;
    flagLabels: Record<FlagColor, string>;
  },
): SearchSuggestion[] {
  const q = draft.trim();
  const suggestions: SearchSuggestion[] = [];

  if (!q) {
    return [
      { id: "is:unapproved", label: "Is: Unapproved", detail: "Needs approval", token: "is:unapproved", group: "Status" },
      { id: "is:uncategorized", label: "Is: Uncategorized", detail: "Missing category", token: "is:uncategorized", group: "Status" },
      { id: "is:uncleared", label: "Is: Uncleared", detail: "Pending bank clearing", token: "is:uncleared", group: "Status" },
      { id: "is:cleared", label: "Is: Cleared", detail: "Cleared but not reconciled", token: "is:cleared", group: "Status" },
      { id: "is:reconciled", label: "Is: Reconciled", detail: "Locked reconciled rows", token: "is:reconciled", group: "Status" },
    ];
  }

  const lower = q.toLowerCase();

  // Numeric draft -> Outflow & Inflow comparisons
  const numericClean = q.replaceAll("$", "").replaceAll(",", "").trim();
  if (/^\d+(\.\d{1,2})?$/.test(numericClean)) {
    const num = Number(numericClean);
    const formatted = num.toFixed(2);
    suggestions.push(
      { id: `out=`, label: `Outflow equals ${formatted}`, detail: `outflow:=${formatted}`, token: `outflow:=${formatted}`, group: "Amount" },
      { id: `out>=`, label: `Outflow more or equal to ${formatted}`, detail: `outflow:>=${formatted}`, token: `outflow:>=${formatted}`, group: "Amount" },
      { id: `out<=`, label: `Outflow less or equal to ${formatted}`, detail: `outflow:<=${formatted}`, token: `outflow:<=${formatted}`, group: "Amount" },
      { id: `in=`, label: `Inflow equals ${formatted}`, detail: `inflow:=${formatted}`, token: `inflow:=${formatted}`, group: "Amount" },
      { id: `in>=`, label: `Inflow more or equal to ${formatted}`, detail: `inflow:>=${formatted}`, token: `inflow:>=${formatted}`, group: "Amount" },
      { id: `in<=`, label: `Inflow less or equal to ${formatted}`, detail: `inflow:<=${formatted}`, token: `inflow:<=${formatted}`, group: "Amount" },
    );
  }

  // Date draft
  const parsedDate = parseDateSpec(q);
  if (parsedDate) {
    suggestions.push(
      { id: `on:${parsedDate}`, label: `On ${parsedDate}`, detail: `on:${parsedDate}`, token: `on:${parsedDate}`, group: "Date" },
      { id: `before:${parsedDate}`, label: `Before ${parsedDate}`, detail: `before:${parsedDate}`, token: `before:${parsedDate}`, group: "Date" },
      { id: `after:${parsedDate}`, label: `After ${parsedDate}`, detail: `after:${parsedDate}`, token: `after:${parsedDate}`, group: "Date" },
    );
  }

  // Month draft -> income:Month YYYY
  const parsedMonth = parseMonthSpec(q);
  if (parsedMonth) {
    suggestions.push({
      id: `income:${parsedMonth}`,
      label: `Income in ${q}`,
      detail: `income:${quoteIfSpaces(q)}`,
      token: `income:${quoteIfSpaces(q)}`,
      group: "Date",
    });
  }

  // Status matches
  const statuses: Array<[string, string]> = [
    ["uncleared", "Is: Uncleared"],
    ["cleared", "Is: Cleared"],
    ["reconciled", "Is: Reconciled"],
    ["unapproved", "Is: Unapproved"],
    ["uncategorized", "Is: Uncategorized"],
  ];
  for (const [val, label] of statuses) {
    if (val.includes(lower) || `is:${val}`.startsWith(lower)) {
      suggestions.push({
        id: `is:${val}`,
        label,
        detail: `is:${val}`,
        token: `is:${val}`,
        group: "Status",
      });
    }
  }

  // Matching Flags (color or custom label)
  for (const color of FLAG_COLORS) {
    const customLabel = options.flagLabels[color] ?? color;
    if (
      color.includes(lower) ||
      customLabel.toLowerCase().includes(lower) ||
      lower.startsWith("flag:")
    ) {
      suggestions.push({
        id: `flag:${color}`,
        label: `Flag: ${customLabel}`,
        detail: `flag:${quoteIfSpaces(customLabel)}`,
        token: `flag:${quoteIfSpaces(customLabel)}`,
        group: "Flag",
      });
    }
  }

  // Matching Payees, Categories, Accounts (top matches)
  const payeeMatches = options.payees
    .filter((p) => p.name.toLowerCase().includes(lower))
    .slice(0, 3);
  for (const p of payeeMatches) {
    suggestions.push({
      id: `payee:${p.name}`,
      label: `Payee: ${p.name}`,
      detail: `payee:${quoteIfSpaces(p.name)}`,
      token: `payee:${quoteIfSpaces(p.name)}`,
      group: "Field",
    });
  }

  const catMatches = options.categories
    .filter((c) => c.name.toLowerCase().includes(lower))
    .slice(0, 3);
  for (const c of catMatches) {
    suggestions.push({
      id: `category:${c.name}`,
      label: `Category: ${c.name}`,
      detail: `category:${quoteIfSpaces(c.name)}`,
      token: `category:${quoteIfSpaces(c.name)}`,
      group: "Field",
    });
  }

  const accMatches = options.accounts
    .filter((a) => a.name.toLowerCase().includes(lower))
    .slice(0, 2);
  for (const a of accMatches) {
    suggestions.push({
      id: `account:${a.name}`,
      label: `Account: ${a.name}`,
      detail: `account:${quoteIfSpaces(a.name)}`,
      token: `account:${quoteIfSpaces(a.name)}`,
      group: "Field",
    });
  }

  // Generic field shortcuts for current draft
  suggestions.push(
    { id: `field:payee:${q}`, label: `Find "${q}" in Payee`, detail: `payee:${quoteIfSpaces(q)}`, token: `payee:${quoteIfSpaces(q)}`, group: "Field" },
    { id: `field:category:${q}`, label: `Find "${q}" in Category`, detail: `category:${quoteIfSpaces(q)}`, token: `category:${quoteIfSpaces(q)}`, group: "Field" },
    { id: `field:memo:${q}`, label: `Find "${q}" in Memo`, detail: `memo:${quoteIfSpaces(q)}`, token: `memo:${quoteIfSpaces(q)}`, group: "Field" },
  );

  // Deduplicate by token
  const seen = new Set<string>();
  return suggestions.filter((s) => {
    if (seen.has(s.token)) return false;
    seen.add(s.token);
    return true;
  });
}
