"use client";

import React, { useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type {
  CategoryOptionDTO,
  FlagColor,
  PayeeOptionDTO,
  SidebarAccountDTO,
} from "@/lib/types";
import {
  buildSearchSuggestions,
  parseRegisterSearchQuery,
  type SearchSuggestion,
} from "@/domain/register-search";

export function RegisterSearchBar({
  value,
  onChange,
  payees,
  categories,
  accounts,
  flagLabels,
  inputRef,
}: {
  value: string;
  onChange: (next: string) => void;
  payees: PayeeOptionDTO[];
  categories: CategoryOptionDTO[];
  accounts: SidebarAccountDTO[];
  flagLabels: Record<FlagColor, string>;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);
  const localRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const effectiveRef = inputRef ?? localRef;

  const chips = useMemo(() => {
    const parsed = parseRegisterSearchQuery(value);
    return parsed.map((t) => t.raw);
  }, [value]);

  const suggestions = useMemo(
    () =>
      buildSearchSuggestions(draft, {
        payees,
        categories,
        accounts,
        flagLabels,
      }).slice(0, 12),
    [draft, payees, categories, accounts, flagLabels],
  );

  const commitToken = (rawToken: string) => {
    const trimmed = rawToken.trim();
    if (!trimmed) return;
    const nextTokens = [...chips, trimmed];
    onChange(nextTokens.join(" "));
    setDraft("");
    setHighlightIdx(0);
    effectiveRef.current?.focus();
  };

  const removeChipAt = (idx: number) => {
    const next = chips.filter((_, i) => i !== idx);
    onChange(next.join(" "));
    effectiveRef.current?.focus();
  };

  const handleSelectSuggestion = (s: SearchSuggestion) => {
    commitToken(s.token);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const hasDraft = draft.trim().length > 0;
    const totalOptions = hasDraft ? suggestions.length + 1 : suggestions.length;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHighlightIdx((i) =>
        totalOptions === 0 ? 0 : (i + 1) % totalOptions,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setHighlightIdx((i) =>
        totalOptions === 0 ? 0 : (i - 1 + totalOptions) % totalOptions,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && hasDraft) {
        if (highlightIdx === 0 || draft.includes(":")) {
          commitToken(draft);
        } else {
          const picked = suggestions[highlightIdx - 1];
          if (picked) {
            handleSelectSuggestion(picked);
          } else {
            commitToken(draft);
          }
        }
      } else if (open && !hasDraft && suggestions[highlightIdx]) {
        handleSelectSuggestion(suggestions[highlightIdx]!);
      } else if (hasDraft) {
        commitToken(draft);
      }
      setOpen(false);
    } else if (e.key === "Escape") {
      setOpen(false);
    } else if (e.key === "Backspace" && !draft && chips.length > 0) {
      e.preventDefault();
      removeChipAt(chips.length - 1);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full min-w-[240px] max-w-md"
      onBlur={(e) => {
        if (!containerRef.current?.contains(e.relatedTarget as Node | null)) {
          if (draft.trim()) {
            commitToken(draft);
          }
          setOpen(false);
        }
      }}
    >
      <div
        onClick={() => {
          effectiveRef.current?.focus();
          setOpen(true);
        }}
        className="flex min-h-[32px] flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white py-1 pr-7 pl-7 text-xs focus-within:border-teal-600"
      >
        <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
        {chips.map((chip, idx) => (
          <span
            key={`${chip}-${idx}`}
            className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold text-teal-800 ring-1 ring-teal-200"
          >
            <span className="max-w-[150px] truncate">{chip}</span>
            <button
              type="button"
              aria-label={`Remove filter ${chip}`}
              onClick={(e) => {
                e.stopPropagation();
                removeChipAt(idx);
              }}
              className="rounded hover:bg-teal-100"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          ref={effectiveRef}
          type="text"
          value={draft}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setDraft(e.target.value);
            setHighlightIdx(0);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            chips.length === 0
              ? "Search or filter (is:unapproved, outflow:>=50...)"
              : "Add filter..."
          }
          className="min-w-[90px] flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />
        {(chips.length > 0 || draft) && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={(e) => {
              e.stopPropagation();
              setDraft("");
              onChange("");
              setOpen(false);
              effectiveRef.current?.focus();
            }}
            className="absolute top-1.5 right-1.5 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && suggestions.length > 0 && (
        <div
          role="listbox"
          className="absolute right-0 left-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 text-xs shadow-xl"
        >
          {draft.trim() && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                commitToken(draft);
              }}
              className={`mb-1 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left ${
                highlightIdx === 0
                  ? "bg-teal-50 font-semibold text-teal-900"
                  : "hover:bg-slate-50"
              }`}
            >
              <span>
                Search anywhere for <strong>&ldquo;{draft.trim()}&rdquo;</strong>
              </span>
              <span className="font-mono text-[10px] text-slate-400">Enter</span>
            </button>
          )}
          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Filter Suggestions
          </div>
          {suggestions.map((s, idx) => {
            const active =
              draft.trim() ? idx + 1 === highlightIdx : idx === highlightIdx;
            return (
              <button
                key={s.id}
                type="button"
                role="option"
                aria-selected={active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelectSuggestion(s);
                }}
                onMouseEnter={() =>
                  setHighlightIdx(draft.trim() ? idx + 1 : idx)
                }
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition ${
                  active
                    ? "bg-teal-50 text-teal-900"
                    : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span className="truncate font-medium">{s.label}</span>
                <span className="shrink-0 font-mono text-[10px] text-slate-400">
                  {s.detail}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
