"use client";

import React, { useEffect, useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Calendar, ChevronLeft, ChevronRight, Repeat } from "lucide-react";
import {
  formatDate,
  todayIsoDate,
  type DateFormatId,
} from "@/domain/formatting";
import {
  SCHEDULED_FREQUENCY_LABELS,
  type ScheduledFrequency,
} from "@/domain/scheduled-dates";

function parseIsoUtc(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) {
    const t = todayIsoDate();
    return new Date(`${t}T00:00:00Z`);
  }
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function formatUtcIso(dt: Date): string {
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function adjustIsoDateByKey(
  iso: string,
  key: string,
  shift: boolean,
): string | null {
  const d = parseIsoUtc(iso);
  if (key === "+" || key === "=" || key === "ArrowRight") {
    d.setUTCDate(d.getUTCDate() + 1);
    return formatUtcIso(d);
  }
  if (key === "-" || key === "ArrowLeft") {
    d.setUTCDate(d.getUTCDate() - 1);
    return formatUtcIso(d);
  }
  if (key === "ArrowDown") {
    d.setUTCDate(d.getUTCDate() + 7);
    return formatUtcIso(d);
  }
  if (key === "ArrowUp") {
    d.setUTCDate(d.getUTCDate() - 7);
    return formatUtcIso(d);
  }
  if (key.toLowerCase() === "t") return todayIsoDate();
  if (key.toLowerCase() === "m") {
    if (shift) {
      return formatUtcIso(
        new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)),
      );
    }
    return formatUtcIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
  }
  if (key.toLowerCase() === "y") {
    return shift
      ? `${d.getUTCFullYear()}-12-31`
      : `${d.getUTCFullYear()}-01-01`;
  }
  return null;
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTH_NAMES = [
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
];

export function DateRepeatPicker({
  date,
  onDateChange,
  dateFormat,
  frequency,
  onFrequencyChange,
  showRepeat = true,
  ariaLabel = "Transaction Date",
}: {
  date: string;
  onDateChange: (nextIso: string) => void;
  dateFormat: DateFormatId;
  frequency?: ScheduledFrequency;
  onFrequencyChange?: (nextFreq: ScheduledFrequency) => void;
  showRepeat?: boolean;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const parsed = useMemo(() => parseIsoUtc(date), [date]);
  const [viewYear, setViewYear] = useState(parsed.getUTCFullYear());
  const [viewMonth, setViewMonth] = useState(parsed.getUTCMonth());

  useEffect(() => {
    setViewYear(parsed.getUTCFullYear());
    setViewMonth(parsed.getUTCMonth());
  }, [parsed]);

  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(Date.UTC(viewYear, viewMonth, 1));
    const startWeekday = firstOfMonth.getUTCDay();
    const startDate = new Date(
      Date.UTC(viewYear, viewMonth, 1 - startWeekday),
    );
    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = 0; i < 42; i++) {
      const cur = new Date(startDate.getTime());
      cur.setUTCDate(startDate.getUTCDate() + i);
      cells.push({
        iso: formatUtcIso(cur),
        day: cur.getUTCDate(),
        inMonth: cur.getUTCMonth() === viewMonth,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const today = todayIsoDate();

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && target.tagName === "SELECT") return;
    if (e.key === "Enter") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (e.key === "Escape") {
      if (open) e.stopPropagation();
      setOpen(false);
      return;
    }
    if (!open && e.key.startsWith("Arrow")) return;
    const adj = adjustIsoDateByKey(date, e.key, e.shiftKey);
    if (adj) {
      e.preventDefault();
      onDateChange(adj);
    }
  };

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(d.getUTCFullYear());
    setViewMonth(d.getUTCMonth());
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          onKeyDown={handleKeyDown}
          className="flex w-full items-center justify-between gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-left text-xs tabular-nums transition hover:border-slate-400 focus:border-teal-600 focus:outline-none"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate font-medium text-slate-900">
              {formatDate(date, dateFormat)}
            </span>
          </span>
          {showRepeat && frequency && frequency !== "never" && (
            <span
              title={`Repeat: ${SCHEDULED_FREQUENCY_LABELS[frequency]}`}
              className="inline-flex shrink-0 items-center gap-0.5 rounded bg-blue-100 px-1 py-0.5 text-[10px] font-semibold text-blue-700"
            >
              <Repeat className="h-2.5 w-2.5" />
            </span>
          )}
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          sideOffset={4}
          align="start"
          onKeyDown={handleKeyDown}
          className="z-[60] w-72 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl"
        >
          {/* Month Header */}
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
              className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="font-semibold text-slate-900">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </div>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
              className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold uppercase text-slate-400">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-1">
                {w}
              </div>
            ))}
          </div>

          {/* Day Grid */}
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {calendarDays.map((cell) => {
              const isSelected = cell.iso === date;
              const isToday = cell.iso === today;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => {
                    onDateChange(cell.iso);
                    const picked = parseIsoUtc(cell.iso);
                    setViewYear(picked.getUTCFullYear());
                    setViewMonth(picked.getUTCMonth());
                  }}
                  className={`rounded-md py-1.5 text-xs tabular-nums transition ${
                    isSelected
                      ? "bg-teal-600 font-bold text-white"
                      : isToday
                        ? "bg-teal-50 font-semibold text-teal-800 ring-1 ring-teal-300"
                        : cell.inMonth
                          ? "text-slate-800 hover:bg-slate-100"
                          : "text-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          {/* Quick Jump Row */}
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px]">
            <button
              type="button"
              onClick={() => {
                onDateChange(today);
                const t = parseIsoUtc(today);
                setViewYear(t.getUTCFullYear());
                setViewMonth(t.getUTCMonth());
              }}
              className="font-semibold text-teal-700 hover:underline"
            >
              Today (T)
            </button>
            <span className="text-[10px] text-slate-400">
              ↑↓←→, +/-, M, Y
            </span>
          </div>

          {/* Integrated Repeat Frequency Picker */}
          {showRepeat && frequency !== undefined && onFrequencyChange && (
            <div className="mt-2.5 border-t border-slate-100 pt-2.5">
              <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <Repeat className="h-3 w-3 text-slate-400" />
                Repeat
              </label>
              <select
                value={frequency}
                onChange={(e) =>
                  onFrequencyChange(e.target.value as ScheduledFrequency)
                }
                aria-label="Repeat Frequency"
                className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              >
                {(
                  Object.entries(SCHEDULED_FREQUENCY_LABELS) as Array<
                    [ScheduledFrequency, string]
                  >
                ).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md bg-teal-600 px-3 py-1 text-xs font-semibold text-white hover:bg-teal-700"
            >
              Done
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
