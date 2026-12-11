import { extractZipArchive } from "./zip";
import { parseCsvGrid } from "./import-parsers";
import {
  todayIsoDate,
  type CurrencyPlacement,
  type DateFormatId,
  type NumberFormatId,
} from "./formatting";
import type { AccountGroup, AccountType, FlagColor } from "@/lib/types";

export type YnabFutureTransactionsMode = "scheduled" | "skip" | "regular";

export interface YnabAccountPreview {
  name: string;
  inferredGroup: AccountGroup;
  inferredType: AccountType;
  transactionCount: number;
  netBalanceMilliunits: string;
}

export interface YnabCategoryGroupSpec {
  name: string;
  categories: string[];
}

export interface YnabMonthlyAssignmentSpec {
  monthKey: string; // YYYY-MM
  groupName: string;
  categoryName: string;
  assignedMilliunits: bigint;
}

export interface YnabSubTransactionSpec {
  categoryGroupName: string | null;
  categoryName: string | null;
  payeeName: string | null;
  transferTargetAccountName: string | null;
  memo: string;
  amountMilliunits: bigint;
}

export interface YnabTransactionSpec {
  tempId: string;
  accountName: string;
  date: string; // YYYY-MM-DD
  payeeName: string | null;
  transferTargetAccountName: string | null;
  categoryGroupName: string | null;
  categoryName: string | null;
  memo: string;
  amountMilliunits: bigint;
  cleared: "uncleared" | "cleared" | "reconciled";
  flagColor: FlagColor | null;
  isSplit: boolean;
  subTransactions: YnabSubTransactionSpec[];
  pairedTransferTempId: string | null;
}

export interface YnabParsedPlan {
  planName: string;
  currencyCode: string;
  currencyPlacement: CurrencyPlacement;
  numberFormat: NumberFormatId;
  dateFormat: DateFormatId;
  exportAsOfDate: string;
  futureTransactionsMode: YnabFutureTransactionsMode;
  accounts: YnabAccountPreview[];
  categoryGroups: YnabCategoryGroupSpec[];
  hiddenCategories: string[];
  assignments: YnabMonthlyAssignmentSpec[];
  transactions: YnabTransactionSpec[];
  scheduledTransactions: YnabTransactionSpec[];
  splitCount: number;
  transferPairCount: number;
  payeeCount: number;
  dateRange: { minDate: string | null; maxDate: string | null };
  warnings: string[];
}

export interface YnabImportPreviewDTO {
  planName: string;
  currencyCode: string;
  currencyPlacement: CurrencyPlacement;
  numberFormat: NumberFormatId;
  dateFormat: DateFormatId;
  exportAsOfDate: string;
  futureTransactionsMode: YnabFutureTransactionsMode;
  accounts: YnabAccountPreview[];
  categoryGroupCount: number;
  categoryCount: number;
  hiddenCategoryCount: number;
  assignmentCount: number;
  transactionCount: number;
  scheduledCount: number;
  splitCount: number;
  transferPairCount: number;
  payeeCount: number;
  dateRange: { minDate: string | null; maxDate: string | null };
  warnings: string[];
}

const MONTH_MAP: Record<string, string> = {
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

const SYMBOL_TO_CURRENCY: Array<[RegExp, string]> = [
  [/₴|грн/i, "UAH"],
  [/€/, "EUR"],
  [/£/, "GBP"],
  [/zł|PLN/i, "PLN"],
  [/CHF/i, "CHF"],
  [/¥/, "JPY"],
  [/₹/, "INR"],
  [/R\$/i, "BRL"],
  [/C\$|CAD/i, "CAD"],
  [/A\$|AUD/i, "AUD"],
  [/\$/, "USD"],
];

const VALID_FLAGS = new Set<FlagColor>([
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
]);

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, " ");
}

function parseYnabMonth(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  const isoFull = /^(\d{4})-(\d{2})-\d{2}$/.exec(s);
  if (isoFull) return `${isoFull[1]}-${isoFull[2]}`;

  // "Dec 2025" or "December 2025"
  const mText = /^([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (mText) {
    const mm = MONTH_MAP[mText[1]!.toLowerCase()];
    if (mm) return `${mText[2]}-${mm}`;
  }
  // "2025 Dec"
  const mRev = /^(\d{4})\s+([A-Za-z]+)$/.exec(s);
  if (mRev) {
    const mm = MONTH_MAP[mRev[2]!.toLowerCase()];
    if (mm) return `${mRev[1]}-${mm}`;
  }
  // "12/2025" or "12.2025"
  const mSlash = /^(\d{1,2})[/.](\d{4})$/.exec(s);
  if (mSlash) {
    const mm = Number(mSlash[1]);
    if (mm >= 1 && mm <= 12) {
      return `${mSlash[2]}-${String(mm).padStart(2, "0")}`;
    }
  }
  return null;
}

function detectCurrencyAndFormat(samples: string[]): {
  currencyCode: string;
  currencyPlacement: CurrencyPlacement;
  numberFormat: NumberFormatId;
} {
  let currencyCode = "USD";
  let beforeCount = 0;
  let afterCount = 0;
  let commaDecCount = 0;
  let dotDecCount = 0;
  let spaceGroupCount = 0;

  for (const raw of samples) {
    const s = raw.trim();
    if (!s) continue;

    for (const [re, code] of SYMBOL_TO_CURRENCY) {
      if (re.test(s)) {
        currencyCode = code;
        const firstDigit = s.search(/\d/);
        const symMatch = re.exec(s);
        if (symMatch && firstDigit >= 0) {
          if (symMatch.index < firstDigit) beforeCount++;
          else afterCount++;
        }
        break;
      }
    }

    if (/\d[\s\u00a0]\d{3}/.test(s)) spaceGroupCount++;
    if (/,\d{2}(?:\D|$)/.test(s) && !/\.\d{2}(?:\D|$)/.test(s)) {
      commaDecCount++;
    } else if (/\.\d{2}(?:\D|$)/.test(s)) {
      dotDecCount++;
    }
  }

  const currencyPlacement: CurrencyPlacement =
    afterCount > beforeCount ? "after" : "before";

  let numberFormat: NumberFormatId = "comma_dot";
  if (commaDecCount > dotDecCount) {
    numberFormat = spaceGroupCount > 0 ? "space_comma" : "dot_comma";
  } else if (spaceGroupCount > 0) {
    numberFormat = "space_dot";
  }

  return { currencyCode, currencyPlacement, numberFormat };
}

/**
 * Parses a localized YNAB currency string (e.g. "$1,234.56", "-€42,10", "1 200,50 ₴")
 * into signed integer milliunits.
 */
export function parseYnabMoneyToMilliunits(raw: string): bigint {
  const s = raw.trim();
  if (!s) return 0n;

  const isNegative =
    s.includes("-") ||
    s.includes("\u2212") ||
    (s.startsWith("(") && s.endsWith(")"));

  // Strip everything except digits, commas, dots
  const cleaned = s.replace(/[^0-9.,]/g, "");
  if (!cleaned) return 0n;

  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  let normalized: string;

  if (lastComma > lastDot) {
    // Decide if lastComma is decimal separator (1-3 digits after it and not 3-digit grouping with multiple commas)
    const afterComma = cleaned.slice(lastComma + 1);
    const commaCount = (cleaned.match(/,/g) ?? []).length;
    if (afterComma.length <= 2 || (commaCount === 1 && lastDot !== -1)) {
      normalized =
        cleaned.slice(0, lastComma).replace(/[.,]/g, "") + "." + afterComma;
    } else {
      normalized = cleaned.replace(/[.,]/g, "");
    }
  } else if (lastDot > lastComma) {
    const afterDot = cleaned.slice(lastDot + 1);
    const dotCount = (cleaned.match(/\./g) ?? []).length;
    if (afterDot.length <= 2 || (dotCount === 1 && lastComma !== -1)) {
      normalized =
        cleaned.slice(0, lastDot).replace(/[.,]/g, "") + "." + afterDot;
    } else {
      normalized = cleaned.replace(/[.,]/g, "");
    }
  } else {
    normalized = cleaned;
  }

  const parts = normalized.split(".");
  const wholeStr = parts[0] || "0";
  const fracStr = (parts[1] || "").slice(0, 3).padEnd(3, "0");
  const absVal = BigInt(wholeStr) * 1000n + BigInt(fracStr);
  return isNegative && absVal !== 0n ? -absVal : absVal;
}

function detectDateFormat(rawDates: string[]): DateFormatId {
  let isoCount = 0;
  let slashYmdCount = 0;
  let dotDmyCount = 0;
  let dashDmyCount = 0;
  let slashFirstGt12 = 0;
  let slashSecondGt12 = 0;
  let slashCount = 0;

  for (const raw of rawDates) {
    const s = raw.trim();
    if (!s) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      isoCount++;
      continue;
    }
    if (/^\d{4}\/\d{2}\/\d{2}$/.test(s)) {
      slashYmdCount++;
      continue;
    }
    if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(s)) {
      dotDmyCount++;
      continue;
    }
    if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(s)) {
      dashDmyCount++;
      continue;
    }
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) {
      slashCount++;
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (a > 12) slashFirstGt12++;
      if (b > 12) slashSecondGt12++;
    }
  }

  if (isoCount >= slashCount && isoCount > 0 && isoCount >= dotDmyCount) {
    return "YYYY-MM-DD";
  }
  if (slashYmdCount > 0 && slashYmdCount >= slashCount) return "YYYY/MM/DD";
  if (dotDmyCount > 0 && dotDmyCount >= slashCount) return "DD.MM.YYYY";
  if (dashDmyCount > 0 && dashDmyCount >= slashCount) return "DD-MM-YYYY";
  if (slashFirstGt12 > slashSecondGt12) return "DD/MM/YYYY";
  return "MM/DD/YYYY";
}

function parseDateWithFormat(raw: string, fmt: DateFormatId): string | null {
  const s = raw.trim();
  if (!s) return null;

  // ISO always unambiguous
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) return s;

  const ymdSlash = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(s);
  if (ymdSlash) {
    return `${ymdSlash[1]}-${ymdSlash[2]!.padStart(2, "0")}-${ymdSlash[3]!.padStart(2, "0")}`;
  }

  const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/.exec(s);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  let y = Number(m[3]);
  if (y < 100) y += 2000;

  let month: number;
  let day: number;
  if (fmt === "DD/MM/YYYY" || fmt === "DD.MM.YYYY" || fmt === "DD-MM-YYYY") {
    day = a;
    month = b;
  } else {
    month = a;
    day = b;
  }

  // Fallback swap if obviously inverted
  if (month > 12 && day <= 12) {
    const tmp = month;
    month = day;
    day = tmp;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${String(y).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseCleared(raw: string): "uncleared" | "cleared" | "reconciled" {
  const s = raw.trim().toLowerCase();
  if (s === "reconciled" || s === "r") return "reconciled";
  if (s === "cleared" || s === "c") return "cleared";
  return "uncleared";
}

function parseFlag(raw: string): FlagColor | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  for (const color of VALID_FLAGS) {
    if (s === color || s.startsWith(color)) return color;
  }
  return null;
}

function extractTransferTarget(payee: string): string | null {
  const m = /^transfer\s*:\s*(.+)$/i.exec(payee.trim());
  return m ? m[1]!.trim() : null;
}

const SPLIT_MEMO_RE = /^Split\s*\((\d+)\s*\/\s*(\d+)\)\s*(.*)$/i;

function isRtaCategoryName(groupName: string | null, catName: string | null): boolean {
  const g = (groupName ?? "").trim().toLowerCase();
  const c = (catName ?? "").trim().toLowerCase();
  return (
    c === "ready to assign" ||
    c === "to be budgeted" ||
    c === "inflow: ready to assign" ||
    (g === "inflow" && (c === "ready to assign" || c === "to be budgeted"))
  );
}

function isSystemGroupName(groupName: string): boolean {
  const g = groupName.trim().toLowerCase();
  return (
    g === "inflow" ||
    g === "internal master category" ||
    g === "credit card payments"
  );
}

function detectTableDelimiter(fileName: string, text: string): string {
  if (fileName.toLowerCase().endsWith(".tsv")) return "\t";
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  const semis = (firstLine.match(/;/g) ?? []).length;
  if (tabs >= 3 && tabs >= commas) return "\t";
  if (semis >= 3 && semis > commas) return ";";
  return ",";
}

/**
 * Parses a standard YNAB Export Plan ZIP archive (`*-Plan.csv|tsv` / `*-Budget.csv|tsv` +
 * `*-Register.csv|tsv`) into a normalized intermediate plan ready for dry-run preview
 * or atomic creation in Envelo (FR-116).
 */
export function parseYnabExportZip(
  zipBytes: Uint8Array,
  overrides?: {
    dateFormat?: DateFormatId;
    currencyCode?: string;
    planName?: string;
    futureTransactionsMode?: YnabFutureTransactionsMode;
    asOfDate?: string;
  },
): YnabParsedPlan {
  const entries = extractZipArchive(zipBytes);
  const decoder = new TextDecoder("utf-8");
  const warnings: string[] = [];

  const tableEntries = entries.filter(
    (e) =>
      !e.name.startsWith("__MACOSX/") &&
      !e.name.split("/").pop()!.startsWith("._") &&
      /\.(?:csv|tsv)$/i.test(e.name),
  );

  let planEntry = tableEntries.find((e) =>
    /(?:plan|budget)\.(?:csv|tsv)$/i.test(e.name),
  );
  let registerEntry = tableEntries.find((e) =>
    /register\.(?:csv|tsv)$/i.test(e.name),
  );

  // Header-based fallback if filenames are localized or renamed
  if (!planEntry || !registerEntry) {
    for (const entry of tableEntries) {
      if (entry === planEntry || entry === registerEntry) continue;
      const sampleText = stripBom(decoder.decode(entry.bytes.subarray(0, 4096)));
      const delim = detectTableDelimiter(entry.name, sampleText);
      const firstRow = (parseCsvGrid(sampleText.split(/\r?\n/, 1)[0] ?? "", delim)[0] ?? []).map(
        normalizeHeader,
      );
      if (
        !registerEntry &&
        firstRow.includes("account") &&
        firstRow.includes("payee") &&
        (firstRow.includes("outflow") || firstRow.includes("inflow"))
      ) {
        registerEntry = entry;
      } else if (
        !planEntry &&
        firstRow.includes("month") &&
        (firstRow.includes("assigned") || firstRow.includes("budgeted"))
      ) {
        planEntry = entry;
      }
    }
  }

  if (!registerEntry && !planEntry) {
    throw new Error(
      "ZIP archive does not contain YNAB Export files (*-Plan.csv/.tsv or *-Register.csv/.tsv)",
    );
  }

  // Derive default plan name & export cutoff date from filename prefix
  // (e.g., "My Budget as of 2026-12-10 - Register.tsv")
  const refName = (planEntry ?? registerEntry)!.name.split("/").pop() ?? "YNAB Plan";
  const asOfMatch = /\bas of (\d{4}-\d{2}-\d{2})\b/i.exec(refName);
  const exportAsOfDate = overrides?.asOfDate ?? asOfMatch?.[1] ?? todayIsoDate();
  const futureTransactionsMode: YnabFutureTransactionsMode =
    overrides?.futureTransactionsMode ?? "scheduled";
  const derivedName =
    refName
      .replace(/\s*-\s*(?:Plan|Budget|Register)\.(?:csv|tsv)$/i, "")
      .replace(/^(?:Plan|Budget|Register)\.(?:csv|tsv)$/i, "")
      .replace(/\s+as of \d{4}-\d{2}-\d{2}.*$/i, "")
      .trim() || "Imported YNAB Plan";

  const parseEntryGrid = (entry: (typeof tableEntries)[number] | undefined) => {
    if (!entry) return [];
    const text = stripBom(decoder.decode(entry.bytes));
    const delimiter = detectTableDelimiter(entry.name, text);
    return parseCsvGrid(text, delimiter);
  };

  const planGrid = parseEntryGrid(planEntry);
  const registerGrid = parseEntryGrid(registerEntry);

  // Collect money samples for currency & format detection
  const moneySamples: string[] = [];
  const planHeaders = (planGrid[0] ?? []).map(normalizeHeader);
  const regHeaders = (registerGrid[0] ?? []).map(normalizeHeader);

  const pIdx = {
    month: planHeaders.indexOf("month"),
    group: planHeaders.indexOf("category group"),
    category: planHeaders.indexOf("category"),
    assigned:
      planHeaders.indexOf("assigned") >= 0
        ? planHeaders.indexOf("assigned")
        : planHeaders.indexOf("budgeted"),
  };

  const rIdx = {
    account: regHeaders.indexOf("account"),
    flag: regHeaders.indexOf("flag"),
    date: regHeaders.indexOf("date"),
    payee: regHeaders.indexOf("payee"),
    groupCat: regHeaders.indexOf("category group/category"),
    group: regHeaders.indexOf("category group"),
    category: regHeaders.indexOf("category"),
    memo: regHeaders.indexOf("memo"),
    outflow: regHeaders.indexOf("outflow"),
    inflow: regHeaders.indexOf("inflow"),
    cleared: regHeaders.indexOf("cleared"),
  };

  for (let i = 1; i < Math.min(planGrid.length, 60); i++) {
    const row = planGrid[i]!;
    if (pIdx.assigned >= 0 && row[pIdx.assigned]) {
      moneySamples.push(row[pIdx.assigned]!);
    }
  }
  const rawDates: string[] = [];
  for (let i = 1; i < registerGrid.length; i++) {
    const row = registerGrid[i]!;
    if (rIdx.date >= 0 && row[rIdx.date]) rawDates.push(row[rIdx.date]!);
    if (i < 80) {
      if (rIdx.outflow >= 0 && row[rIdx.outflow]) {
        moneySamples.push(row[rIdx.outflow]!);
      }
      if (rIdx.inflow >= 0 && row[rIdx.inflow]) {
        moneySamples.push(row[rIdx.inflow]!);
      }
    }
  }

  const detectedCurrency = detectCurrencyAndFormat(moneySamples);
  const currencyCode = overrides?.currencyCode?.toUpperCase() || detectedCurrency.currencyCode;
  const dateFormat = overrides?.dateFormat ?? detectDateFormat(rawDates);

  // Track Category Groups, Categories, Hidden Categories, Credit Card names from Plan.csv
  const groupCategoriesMap = new Map<string, Set<string>>();
  const hiddenCategoriesSet = new Set<string>();
  const ccAccountNameHints = new Set<string>();
  const assignments: YnabMonthlyAssignmentSpec[] = [];

  const ensureGroupCat = (gName: string, cName: string) => {
    const g = gName.trim();
    const c = cName.trim();
    if (!g || !c) return;
    if (g.toLowerCase() === "credit card payments") {
      ccAccountNameHints.add(c.toLowerCase());
      return;
    }
    if (g.toLowerCase() === "hidden categories") {
      hiddenCategoriesSet.add(c);
      return;
    }
    if (isSystemGroupName(g) || isRtaCategoryName(g, c)) return;
    let set = groupCategoriesMap.get(g);
    if (!set) {
      set = new Set();
      groupCategoriesMap.set(g, set);
    }
    set.add(c);
  };

  if (planGrid.length > 1) {
    for (let i = 1; i < planGrid.length; i++) {
      const row = planGrid[i]!;
      const rawMonth = pIdx.month >= 0 ? (row[pIdx.month] ?? "") : "";
      const rawGroup = pIdx.group >= 0 ? (row[pIdx.group] ?? "").trim() : "";
      const rawCat = pIdx.category >= 0 ? (row[pIdx.category] ?? "").trim() : "";
      const rawAssigned =
        pIdx.assigned >= 0 ? (row[pIdx.assigned] ?? "") : "";

      if (!rawGroup || !rawCat) continue;
      if (rawGroup.toLowerCase() === "credit card payments") {
        ccAccountNameHints.add(rawCat.toLowerCase());
      }
      ensureGroupCat(rawGroup, rawCat);

      const monthKey = parseYnabMonth(rawMonth);
      const assigned = parseYnabMoneyToMilliunits(rawAssigned);
      if (
        monthKey &&
        assigned !== 0n &&
        !isRtaCategoryName(rawGroup, rawCat) &&
        rawGroup.toLowerCase() !== "inflow"
      ) {
        assignments.push({
          monthKey,
          groupName: rawGroup,
          categoryName: rawCat,
          assignedMilliunits: assigned,
        });
      }
    }
  } else if (!planEntry) {
    warnings.push(
      "No *-Plan.csv / *-Budget.csv found; monthly budget assignments will start at 0.",
    );
  }

  // Parse Register.csv rows
  interface RawRegRow {
    accountName: string;
    flagColor: FlagColor | null;
    date: string;
    payeeName: string;
    groupName: string | null;
    categoryName: string | null;
    memo: string;
    amountMilliunits: bigint;
    cleared: "uncleared" | "cleared" | "reconciled";
  }

  const rawRows: RawRegRow[] = [];
  const accountStats = new Map<
    string,
    {
      txCount: number;
      netBalance: bigint;
      hasCategoryOrRta: boolean;
      hasStartingBalance: boolean;
    }
  >();

  let skippedBadDateCount = 0;
  for (let i = 1; i < registerGrid.length; i++) {
    const row = registerGrid[i]!;
    const accountName = (rIdx.account >= 0 ? row[rIdx.account] : "")?.trim() ?? "";
    const rawDate = (rIdx.date >= 0 ? row[rIdx.date] : "")?.trim() ?? "";
    if (!accountName || !rawDate) continue;

    const isoDate = parseDateWithFormat(rawDate, dateFormat);
    if (!isoDate) {
      skippedBadDateCount++;
      continue;
    }

    const payeeName = (rIdx.payee >= 0 ? row[rIdx.payee] : "")?.trim() ?? "";
    let groupName = (rIdx.group >= 0 ? row[rIdx.group] : "")?.trim() || null;
    let categoryName =
      (rIdx.category >= 0 ? row[rIdx.category] : "")?.trim() || null;

    if ((!groupName || !categoryName) && rIdx.groupCat >= 0) {
      const combined = (row[rIdx.groupCat] ?? "").trim();
      if (combined.includes(":")) {
        const idx = combined.indexOf(":");
        groupName = groupName ?? combined.slice(0, idx).trim();
        categoryName = categoryName ?? combined.slice(idx + 1).trim();
      }
    }

    const memo = (rIdx.memo >= 0 ? row[rIdx.memo] : "")?.trim() ?? "";
    const outflow = parseYnabMoneyToMilliunits(
      rIdx.outflow >= 0 ? (row[rIdx.outflow] ?? "") : "",
    );
    const inflow = parseYnabMoneyToMilliunits(
      rIdx.inflow >= 0 ? (row[rIdx.inflow] ?? "") : "",
    );
    const amountMilliunits = inflow - outflow;
    const cleared = parseCleared(
      rIdx.cleared >= 0 ? (row[rIdx.cleared] ?? "") : "",
    );
    const flagColor = parseFlag(rIdx.flag >= 0 ? (row[rIdx.flag] ?? "") : "");

    if (groupName && categoryName) {
      ensureGroupCat(groupName, categoryName);
    }

    rawRows.push({
      accountName,
      flagColor,
      date: isoDate,
      payeeName,
      groupName,
      categoryName,
      memo,
      amountMilliunits,
      cleared,
    });

    const st = accountStats.get(accountName) ?? {
      txCount: 0,
      netBalance: 0n,
      hasCategoryOrRta: false,
      hasStartingBalance: false,
    };
    st.txCount += 1;
    st.netBalance += amountMilliunits;
    if (
      (groupName && categoryName) ||
      isRtaCategoryName(groupName, categoryName)
    ) {
      st.hasCategoryOrRta = true;
    }
    if (payeeName.toLowerCase() === "starting balance") {
      st.hasStartingBalance = true;
    }
    accountStats.set(accountName, st);
  }

  if (skippedBadDateCount > 0) {
    warnings.push(
      `Skipped ${skippedBadDateCount} register row(s) with unrecognized date format.`,
    );
  }

  // Reassemble Split (1/N) .. Split (N/N) consecutive rows
  const transactions: YnabTransactionSpec[] = [];
  let seq = 0;
  let idx = 0;

  while (idx < rawRows.length) {
    const r = rawRows[idx]!;
    const splitMatch = SPLIT_MEMO_RE.exec(r.memo);

    if (splitMatch && Number(splitMatch[1]) === 1 && Number(splitMatch[2]) >= 2) {
      const totalParts = Number(splitMatch[2]);
      const group: RawRegRow[] = [r];
      let j = idx + 1;
      while (j < rawRows.length && group.length < totalParts) {
        const nextRow = rawRows[j]!;
        const nextMatch = SPLIT_MEMO_RE.exec(nextRow.memo);
        if (
          nextRow.accountName === r.accountName &&
          nextRow.date === r.date &&
          nextMatch &&
          Number(nextMatch[1]) === group.length + 1 &&
          Number(nextMatch[2]) === totalParts
        ) {
          group.push(nextRow);
          j++;
        } else {
          break;
        }
      }

      if (group.length >= 2) {
        const subs: YnabSubTransactionSpec[] = group.map((part) => {
          const pm = SPLIT_MEMO_RE.exec(part.memo);
          const cleanMemo = pm ? pm[3]!.trim() : part.memo;
          const tTarget = extractTransferTarget(part.payeeName);
          return {
            categoryGroupName: part.groupName,
            categoryName: part.categoryName,
            payeeName: tTarget ? null : part.payeeName || null,
            transferTargetAccountName: tTarget,
            memo: cleanMemo,
            amountMilliunits: part.amountMilliunits,
          };
        });
        const totalAmount = subs.reduce((acc, s) => acc + s.amountMilliunits, 0n);
        const topPayee = extractTransferTarget(r.payeeName)
          ? null
          : r.payeeName || null;

        transactions.push({
          tempId: `tx-${++seq}`,
          accountName: r.accountName,
          date: r.date,
          payeeName: topPayee,
          transferTargetAccountName: null,
          categoryGroupName: null,
          categoryName: null,
          memo: "",
          amountMilliunits: totalAmount,
          cleared: r.cleared,
          flagColor: r.flagColor,
          isSplit: true,
          subTransactions: subs,
          pairedTransferTempId: null,
        });
        idx = j;
        continue;
      }
    }

    const transferTarget = extractTransferTarget(r.payeeName);
    transactions.push({
      tempId: `tx-${++seq}`,
      accountName: r.accountName,
      date: r.date,
      payeeName: transferTarget ? null : r.payeeName || null,
      transferTargetAccountName: transferTarget,
      categoryGroupName: r.groupName,
      categoryName: r.categoryName,
      memo: r.memo,
      amountMilliunits: r.amountMilliunits,
      cleared: r.cleared,
      flagColor: r.flagColor,
      isSplit: false,
      subTransactions: [],
      pairedTransferTempId: null,
    });
    idx++;
  }

  // Pair reciprocal non-split Transfer : <Account> rows so they link instead of duplicating
  const knownAccountLower = new Map<string, string>();
  for (const accName of accountStats.keys()) {
    knownAccountLower.set(accName.toLowerCase(), accName);
  }

  // Key: `${date}|${srcLower}|${dstLower}|${amountMilliunits}`
  const unmatchedTransferIndex = new Map<string, YnabTransactionSpec[]>();

  for (const tx of transactions) {
    if (tx.isSplit || !tx.transferTargetAccountName) continue;
    const targetCanonical = knownAccountLower.get(
      tx.transferTargetAccountName.toLowerCase(),
    );
    if (!targetCanonical) {
      // Peer account not in export -> preserve as regular payee so balance stays accurate
      tx.payeeName = `Transfer : ${tx.transferTargetAccountName}`;
      tx.transferTargetAccountName = null;
      continue;
    }
    tx.transferTargetAccountName = targetCanonical;

    const reciprocalKey = `${tx.date}|${targetCanonical.toLowerCase()}|${tx.accountName.toLowerCase()}|${(-tx.amountMilliunits).toString()}`;
    const bucket = unmatchedTransferIndex.get(reciprocalKey);
    if (bucket && bucket.length > 0) {
      const peer = bucket.shift()!;
      tx.pairedTransferTempId = peer.tempId;
      peer.pairedTransferTempId = tx.tempId;
    } else {
      const ownKey = `${tx.date}|${tx.accountName.toLowerCase()}|${targetCanonical.toLowerCase()}|${tx.amountMilliunits.toString()}`;
      const list = unmatchedTransferIndex.get(ownKey) ?? [];
      list.push(tx);
      unmatchedTransferIndex.set(ownKey, list);
    }
  }

  let unmatchedTransferCount = 0;
  for (const list of unmatchedTransferIndex.values()) {
    for (const tx of list) {
      unmatchedTransferCount++;
      tx.payeeName = `Transfer : ${tx.transferTargetAccountName}`;
      tx.transferTargetAccountName = null;
    }
  }
  if (unmatchedTransferCount > 0) {
    warnings.push(
      `${unmatchedTransferCount} one-sided transfer row(s) had no matching peer in the export and will be imported as regular transactions.`,
    );
  }

  // Partition upcoming future-dated uncleared rows (YNAB scheduled transactions)
  // vs posted historical transactions.
  const isFutureScheduled = (tx: YnabTransactionSpec) =>
    tx.date > exportAsOfDate && tx.cleared === "uncleared";

  let postedTransactions: YnabTransactionSpec[];
  const scheduledTransactions: YnabTransactionSpec[] = [];

  if (futureTransactionsMode === "regular") {
    postedTransactions = transactions;
  } else {
    postedTransactions = [];
    const futureRaw: YnabTransactionSpec[] = [];
    for (const tx of transactions) {
      if (isFutureScheduled(tx)) {
        futureRaw.push(tx);
      } else {
        postedTransactions.push(tx);
      }
    }

    // Break transfer link if one side ended up in futureRaw and the other in posted (rare)
    const futureTempIds = new Set(futureRaw.map((t) => t.tempId));
    for (const tx of postedTransactions) {
      if (tx.pairedTransferTempId && futureTempIds.has(tx.pairedTransferTempId)) {
        tx.pairedTransferTempId = null;
      }
    }

    if (futureTransactionsMode === "scheduled") {
      // Deduplicate reciprocal paired future transfers so we create ONE scheduled
      // transfer (preferring the outflow / source account side) instead of duplicates.
      const consumedFutureTransferIds = new Set<string>();
      const futureById = new Map(futureRaw.map((t) => [t.tempId, t]));
      for (const tx of futureRaw) {
        if (consumedFutureTransferIds.has(tx.tempId)) continue;
        if (tx.pairedTransferTempId && futureById.has(tx.pairedTransferTempId)) {
          const peer = futureById.get(tx.pairedTransferTempId)!;
          consumedFutureTransferIds.add(tx.tempId);
          consumedFutureTransferIds.add(peer.tempId);
          // Pick the outflow side (negative amount) as the scheduled item
          const chosen = tx.amountMilliunits <= 0n ? tx : peer;
          scheduledTransactions.push(chosen);
        } else {
          scheduledTransactions.push(tx);
        }
      }
    }
  }

  // Recompute per-account posted balances & counts so preview matches real working balances
  const postedBalanceByAcc = new Map<string, bigint>();
  const postedCountByAcc = new Map<string, number>();
  for (const tx of postedTransactions) {
    postedBalanceByAcc.set(
      tx.accountName,
      (postedBalanceByAcc.get(tx.accountName) ?? 0n) + tx.amountMilliunits,
    );
    postedCountByAcc.set(
      tx.accountName,
      (postedCountByAcc.get(tx.accountName) ?? 0) + 1,
    );
  }

  // Infer account groups & types
  const accounts: YnabAccountPreview[] = Array.from(accountStats.entries()).map(
    ([name, st]) => {
      const postedBal = postedBalanceByAcc.get(name) ?? 0n;
      const postedCount = postedCountByAcc.get(name) ?? 0;
      let inferredGroup: AccountGroup = "cash";
      let inferredType: AccountType = "checking";

      if (
        ccAccountNameHints.has(name.toLowerCase()) ||
        /\b(credit|visa|mastercard|amex|card)\b/i.test(name)
      ) {
        inferredGroup = "credit";
        inferredType = "credit_card";
      } else if (!st.hasCategoryOrRta && st.txCount > 0) {
        inferredGroup = "tracking";
        inferredType = postedBal < 0n ? "liability" : "asset";
      } else if (/\b(savings|jar|deposit|reserve)\b/i.test(name)) {
        inferredGroup = "cash";
        inferredType = "savings";
      } else if (/\b(cash|wallet)\b/i.test(name)) {
        inferredGroup = "cash";
        inferredType = "cash";
      }

      return {
        name,
        inferredGroup,
        inferredType,
        transactionCount: postedCount,
        netBalanceMilliunits: postedBal.toString(),
      };
    },
  );

  const categoryGroups: YnabCategoryGroupSpec[] = Array.from(
    groupCategoriesMap.entries(),
  ).map(([name, catSet]) => ({
    name,
    categories: Array.from(catSet),
  }));
  const hiddenCategories = Array.from(hiddenCategoriesSet);

  const payeeSet = new Set<string>();
  let minDate: string | null = null;
  let maxDate: string | null = null;
  for (const tx of postedTransactions) {
    if (!minDate || tx.date < minDate) minDate = tx.date;
    if (!maxDate || tx.date > maxDate) maxDate = tx.date;
    if (tx.payeeName) payeeSet.add(tx.payeeName);
    for (const s of tx.subTransactions) {
      if (s.payeeName) payeeSet.add(s.payeeName);
    }
  }
  for (const sTx of scheduledTransactions) {
    if (sTx.payeeName) payeeSet.add(sTx.payeeName);
    for (const s of sTx.subTransactions) {
      if (s.payeeName) payeeSet.add(s.payeeName);
    }
  }

  const postedSplitCount = postedTransactions.filter((t) => t.isSplit).length;
  const postedTransferPairCount = Math.floor(
    postedTransactions.filter((t) => t.pairedTransferTempId !== null).length / 2,
  );

  return {
    planName: overrides?.planName?.trim() || derivedName,
    currencyCode,
    currencyPlacement: detectedCurrency.currencyPlacement,
    numberFormat: detectedCurrency.numberFormat,
    dateFormat,
    exportAsOfDate,
    futureTransactionsMode,
    accounts,
    categoryGroups,
    hiddenCategories,
    assignments,
    transactions: postedTransactions,
    scheduledTransactions,
    splitCount: postedSplitCount,
    transferPairCount: postedTransferPairCount,
    payeeCount: payeeSet.size,
    dateRange: { minDate, maxDate },
    warnings,
  };
}

export function toYnabImportPreviewDTO(
  parsed: YnabParsedPlan,
): YnabImportPreviewDTO {
  const categoryCount = parsed.categoryGroups.reduce(
    (sum, g) => sum + g.categories.length,
    0,
  );
  return {
    planName: parsed.planName,
    currencyCode: parsed.currencyCode,
    currencyPlacement: parsed.currencyPlacement,
    numberFormat: parsed.numberFormat,
    dateFormat: parsed.dateFormat,
    exportAsOfDate: parsed.exportAsOfDate,
    futureTransactionsMode: parsed.futureTransactionsMode,
    accounts: parsed.accounts,
    categoryGroupCount: parsed.categoryGroups.length,
    categoryCount,
    hiddenCategoryCount: parsed.hiddenCategories.length,
    assignmentCount: parsed.assignments.length,
    transactionCount: parsed.transactions.length,
    scheduledCount: parsed.scheduledTransactions.length,
    splitCount: parsed.splitCount,
    transferPairCount: parsed.transferPairCount,
    payeeCount: parsed.payeeCount,
    dateRange: parsed.dateRange,
    warnings: parsed.warnings,
  };
}
