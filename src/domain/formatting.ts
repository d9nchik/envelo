import { getCurrencyInfo } from "./currencies";
import { absBigInt, MILLI_FACTOR } from "./milliunits";

export type CurrencyPlacement = "before" | "after" | "hidden";

export type NumberFormatId =
  | "comma_dot"
  | "dot_comma"
  | "space_dot"
  | "apostrophe_dot"
  | "space_dash"
  | "space_comma"
  | "comma_slash"
  | "indian_comma_dot";

export type DateFormatId =
  | "YYYY/MM/DD"
  | "YYYY-MM-DD"
  | "DD-MM-YYYY"
  | "DD/MM/YYYY"
  | "DD.MM.YYYY"
  | "MM/DD/YYYY"
  | "YYYY.MM.DD";

export interface PlanFormatSettings {
  currencyCode: string;
  currencyPlacement: CurrencyPlacement;
  numberFormat: NumberFormatId;
  dateFormat: DateFormatId;
}

export interface NumberFormatSpec {
  id: NumberFormatId;
  label: string;
  groupSeparator: string;
  decimalSeparator: string;
  indianGrouping?: boolean;
}

export const NUMBER_FORMATS: readonly NumberFormatSpec[] = [
  { id: "comma_dot", label: "123,456.78", groupSeparator: ",", decimalSeparator: "." },
  { id: "dot_comma", label: "123.456,78", groupSeparator: ".", decimalSeparator: "," },
  { id: "space_dot", label: "123 456.78", groupSeparator: " ", decimalSeparator: "." },
  { id: "apostrophe_dot", label: "123'456.78", groupSeparator: "'", decimalSeparator: "." },
  { id: "space_dash", label: "123 456-78", groupSeparator: " ", decimalSeparator: "-" },
  { id: "space_comma", label: "123 456,78", groupSeparator: " ", decimalSeparator: "," },
  { id: "comma_slash", label: "123,456/78", groupSeparator: ",", decimalSeparator: "/" },
  {
    id: "indian_comma_dot",
    label: "1,23,456.78",
    groupSeparator: ",",
    decimalSeparator: ".",
    indianGrouping: true,
  },
];

export const DATE_FORMATS: readonly DateFormatId[] = [
  "YYYY/MM/DD",
  "YYYY-MM-DD",
  "DD-MM-YYYY",
  "DD/MM/YYYY",
  "DD.MM.YYYY",
  "MM/DD/YYYY",
  "YYYY.MM.DD",
];

const numberFormatMap = new Map<NumberFormatId, NumberFormatSpec>(
  NUMBER_FORMATS.map((f) => [f.id, f]),
);

export function getNumberFormatSpec(id: NumberFormatId): NumberFormatSpec {
  return numberFormatMap.get(id) ?? NUMBER_FORMATS[0]!;
}

function groupIntegerPart(digits: string, sep: string, indian?: boolean): string {
  if (digits.length <= 3) return digits;
  if (indian) {
    const last3 = digits.slice(-3);
    const rest = digits.slice(0, -3);
    const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, sep);
    return `${groupedRest}${sep}${last3}`;
  }
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/**
 * Formats integer milliunits according to Plan formatting settings (FR-004).
 */
export function formatMoney(
  milliunits: bigint,
  settings: Pick<
    PlanFormatSettings,
    "currencyCode" | "currencyPlacement" | "numberFormat"
  >,
): string {
  const currency = getCurrencyInfo(settings.currencyCode);
  const spec = getNumberFormatSpec(settings.numberFormat);
  const isNeg = milliunits < 0n;
  const abs = absBigInt(milliunits);

  const intPart = abs / MILLI_FACTOR;
  const groupedInt = groupIntegerPart(
    intPart.toString(),
    spec.groupSeparator,
    spec.indianGrouping,
  );

  let numberStr = groupedInt;
  if (currency.decimals > 0) {
    const divisor = 10n ** BigInt(3 - currency.decimals);
    const frac = ((abs % MILLI_FACTOR) / divisor)
      .toString()
      .padStart(currency.decimals, "0");
    numberStr = `${groupedInt}${spec.decimalSeparator}${frac}`;
  }

  const sign = isNeg ? "-" : "";
  if (settings.currencyPlacement === "hidden") {
    return `${sign}${numberStr}`;
  }
  if (settings.currencyPlacement === "after") {
    return `${sign}${numberStr} ${currency.symbol}`;
  }
  // before
  return `${sign}${currency.symbol}${numberStr}`;
}

/**
 * Formats an ISO date string (`YYYY-MM-DD`) according to the Plan's date format.
 */
export function formatDate(isoDate: string, format: DateFormatId): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const [, yyyy, mm, dd] = match;
  switch (format) {
    case "YYYY/MM/DD":
      return `${yyyy}/${mm}/${dd}`;
    case "YYYY-MM-DD":
      return `${yyyy}-${mm}-${dd}`;
    case "DD-MM-YYYY":
      return `${dd}-${mm}-${yyyy}`;
    case "DD/MM/YYYY":
      return `${dd}/${mm}/${yyyy}`;
    case "DD.MM.YYYY":
      return `${dd}.${mm}.${yyyy}`;
    case "MM/DD/YYYY":
      return `${mm}/${dd}/${yyyy}`;
    case "YYYY.MM.DD":
      return `${yyyy}.${mm}.${dd}`;
  }
}

const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const MONTH_LONG_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export function parseMonthKey(monthKey: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) {
    throw new Error(`Invalid monthKey: "${monthKey}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month number in "${monthKey}"`);
  }
  return { year, month };
}

export function toMonthKey(year: number, month: number): string {
  return `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}`;
}

export function addMonths(monthKey: string, delta: number): string {
  const { year, month } = parseMonthKey(monthKey);
  const total = year * 12 + (month - 1) + delta;
  const newYear = Math.floor(total / 12);
  const newMonth = (total % 12 + 12) % 12 + 1;
  return toMonthKey(newYear, newMonth);
}

export function compareMonthKeys(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function getMonthSequence(startMonth: string, endMonth: string): string[] {
  if (compareMonthKeys(startMonth, endMonth) > 0) return [];
  const result: string[] = [];
  let cur = startMonth;
  while (compareMonthKeys(cur, endMonth) <= 0) {
    result.push(cur);
    cur = addMonths(cur, 1);
  }
  return result;
}

export function formatMonthShort(monthKey: string): string {
  const { year, month } = parseMonthKey(monthKey);
  return `${MONTH_SHORT_NAMES[month - 1]} ${year}`;
}

export function formatMonthLong(monthKey: string): string {
  const { year, month } = parseMonthKey(monthKey);
  return `${MONTH_LONG_NAMES[month - 1]} ${year}`;
}

export function dateToMonthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = (now.getMonth() + 1).toString().padStart(2, "0");
  const d = now.getDate().toString().padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function currentMonthKey(): string {
  return todayIsoDate().slice(0, 7);
}

export function formatRelativeDaysAgo(isoTimestamp: string | Date | null): string {
  if (!isoTimestamp) return "Never reconciled";
  const date = typeof isoTimestamp === "string" ? new Date(isoTimestamp) : isoTimestamp;
  const diffMs = Date.now() - date.getTime();
  const days = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  if (days === 0) return "Reconciled today";
  if (days === 1) return "Reconciled 1 day ago";
  return `Reconciled ${days} days ago`;
}

/**
 * Formats a category display label in YNAB style (`Group: Category`, e.g. `🌭 Eating: 🥛 Vasya milk`),
 * keeping system `Inflow: Ready to Assign` and already-prefixed labels clean without double-prefixing.
 */
export function formatCategoryLabel(
  groupName: string | null | undefined,
  categoryName: string,
  isRta = false,
): string {
  if (isRta) return categoryName;
  const g = groupName?.trim();
  if (!g || g.toLowerCase() === "internal master category") {
    return categoryName;
  }
  if (categoryName.toLowerCase().startsWith(`${g.toLowerCase()}:`)) {
    return categoryName;
  }
  return `${g}: ${categoryName}`;
}
