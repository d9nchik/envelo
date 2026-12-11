import { dateToMonthKey, parseMonthKey } from "./formatting";

export type ScheduledFrequency =
  | "never"
  | "daily"
  | "weekly"
  | "every_other_week"
  | "twice_a_month"
  | "every_4_weeks"
  | "monthly"
  | "every_other_month"
  | "every_3_months"
  | "every_4_months"
  | "twice_a_year"
  | "yearly"
  | "every_other_year";

export const SCHEDULED_FREQUENCY_LABELS: Record<ScheduledFrequency, string> = {
  never: "Never",
  daily: "Daily",
  weekly: "Weekly",
  every_other_week: "Every other week",
  twice_a_month: "Twice a month",
  every_4_weeks: "Every 4 weeks",
  monthly: "Monthly",
  every_other_month: "Every other month",
  every_3_months: "Every 3 months",
  every_4_months: "Every 4 months",
  twice_a_year: "Twice a year",
  yearly: "Yearly",
  every_other_year: "Every other year",
};

function parseIsoDate(iso: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`Invalid ISO date: "${iso}"`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${year.toString().padStart(4, "0")}-${month
    .toString()
    .padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

function addDaysIso(iso: string, days: number): string {
  const { year, month, day } = parseIsoDate(iso);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return formatIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function addMonthsClamped(iso: string, monthsDelta: number): string {
  const { year, month, day } = parseIsoDate(iso);
  const totalMonths = year * 12 + (month - 1) + monthsDelta;
  const newYear = Math.floor(totalMonths / 12);
  const newMonth = ((totalMonths % 12) + 12) % 12 + 1;
  const clampedDay = Math.min(day, daysInMonth(newYear, newMonth));
  return formatIsoDate(newYear, newMonth, clampedDay);
}

/**
 * Advances a scheduled transaction date by one period across all 13 frequencies (FR-063).
 * Returns `null` when frequency === "never".
 */
export function advanceScheduledDate(
  isoDate: string,
  frequency: ScheduledFrequency,
): string | null {
  switch (frequency) {
    case "never":
      return null;
    case "daily":
      return addDaysIso(isoDate, 1);
    case "weekly":
      return addDaysIso(isoDate, 7);
    case "every_other_week":
      return addDaysIso(isoDate, 14);
    case "every_4_weeks":
      return addDaysIso(isoDate, 28);
    case "twice_a_month": {
      const { year, month, day } = parseIsoDate(isoDate);
      if (day <= 15) {
        const target = Math.min(day + 15, daysInMonth(year, month));
        return formatIsoDate(year, month, target);
      }
      // Advance into next month at day - 15 (clamped to >= 1)
      const nextMonth = addMonthsClamped(formatIsoDate(year, month, 1), 1);
      const { year: ny, month: nm } = parseIsoDate(nextMonth);
      const target = Math.max(1, Math.min(day - 15, daysInMonth(ny, nm)));
      return formatIsoDate(ny, nm, target);
    }
    case "monthly":
      return addMonthsClamped(isoDate, 1);
    case "every_other_month":
      return addMonthsClamped(isoDate, 2);
    case "every_3_months":
      return addMonthsClamped(isoDate, 3);
    case "every_4_months":
      return addMonthsClamped(isoDate, 4);
    case "twice_a_year":
      return addMonthsClamped(isoDate, 6);
    case "yearly":
      return addMonthsClamped(isoDate, 12);
    case "every_other_year":
      return addMonthsClamped(isoDate, 24);
  }
}

/**
 * Counts how many times a weekday (`0 = Sunday .. 6 = Saturday`) occurs in a given `YYYY-MM` month.
 * Used by Weekly Targets (FR-041): returns 4 or 5.
 */
export function countWeekdaysInMonth(monthKey: string, dayOfWeek: number): number {
  const { year, month } = parseMonthKey(monthKey);
  const totalDays = daysInMonth(year, month);
  let count = 0;
  for (let d = 1; d <= totalDays; d++) {
    const dow = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    if (dow === dayOfWeek) count++;
  }
  return count;
}

/**
 * Computes all occurrence dates of a scheduled transaction that fall within `monthKey`
 * starting from `nextOccurrenceDate` (for Scheduled Outflow Underfunded awareness, FR-047).
 */
export function getOccurrencesInMonth(
  nextOccurrenceDate: string,
  frequency: ScheduledFrequency,
  monthKey: string,
): string[] {
  const occurrences: string[] = [];
  let cursor: string | null = nextOccurrenceDate;
  let guard = 0;
  const maxMonthEnd = `${monthKey}-31`;

  while (cursor && cursor <= maxMonthEnd && guard < 400) {
    guard++;
    if (dateToMonthKey(cursor) === monthKey) {
      occurrences.push(cursor);
    }
    cursor = advanceScheduledDate(cursor, frequency);
  }
  return occurrences;
}

/**
 * Counts how many unentered occurrences of a scheduled transaction fall within the
 * inclusive month range `[fromMonthKey, toMonthKeyInclusive]` starting from `nextOccurrenceDate`.
 * Used to reserve already-earmarked future available funds for earlier scheduled bills.
 */
export function countOccurrencesInMonthRange(
  nextOccurrenceDate: string,
  frequency: ScheduledFrequency,
  fromMonthKey: string,
  toMonthKeyInclusive: string,
): number {
  if (fromMonthKey > toMonthKeyInclusive) return 0;
  let count = 0;
  let cursor: string | null = nextOccurrenceDate;
  let guard = 0;
  const maxMonthEnd = `${toMonthKeyInclusive}-31`;

  while (cursor && cursor <= maxMonthEnd && guard < 1500) {
    guard++;
    const mk = dateToMonthKey(cursor);
    if (mk >= fromMonthKey && mk <= toMonthKeyInclusive) {
      count++;
    }
    cursor = advanceScheduledDate(cursor, frequency);
  }
  return count;
}

/**
 * Computes the inclusive number of months from `fromMonthKey` to `toMonthKey`.
 */
export function monthsBetweenInclusive(
  fromMonthKey: string,
  toMonthKey: string,
): number {
  const a = parseMonthKey(fromMonthKey);
  const b = parseMonthKey(toMonthKey);
  return (b.year - a.year) * 12 + (b.month - a.month) + 1;
}
