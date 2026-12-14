"use client";

import React, { useEffect, useRef, useState } from "react";
import { twMerge } from "tailwind-merge";
import {
  evaluateMoneyExpression,
  milliunitsToInputString,
} from "@/domain/milliunits";
import { getCurrencyInfo } from "@/domain/currencies";
import {
  getNumberFormatSpec,
  type PlanFormatSettings,
} from "@/domain/formatting";

interface MoneyInputProps {
  valueMilliunits: bigint;
  formatSettings: Pick<
    PlanFormatSettings,
    "currencyCode" | "currencyPlacement" | "numberFormat"
  >;
  onCommit: (nextMilliunits: bigint) => void;
  onLiveChange?: (nextMilliunits: bigint) => void;
  onCancel?: () => void;
  /** Optional initial text seed (e.g. when opened by typing a digit); skips select-all on focus */
  initialText?: string;
  /** Optional spreadsheet navigation callback for Enter / Tab / Shift+Tab (FR-135) */
  onCommitAndNavigate?: (
    nextMilliunits: bigint,
    nav: "enter" | "tab" | "shift-tab",
  ) => void;
  /** Optional form submit callback on Enter or Cmd/Ctrl+Enter (FR-139) */
  onEnterSubmit?: (nextMilliunits: bigint, metaOrCtrl: boolean) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  allowEmptyAsZero?: boolean;
  ariaLabel?: string;
  /** Grow width dynamically to fit current text/placeholder (useful with adjacent currency symbols). */
  autoSize?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
}

/**
 * Monetary input supporting inline arithmetic (`+`, `-`, `*`, `x`, `/`, parens)
 * evaluated with exact BigInt rational math on Enter or blur (FR-016).
 */
export function MoneyInput({
  valueMilliunits,
  formatSettings,
  onCommit,
  onLiveChange,
  onCancel,
  initialText,
  onCommitAndNavigate,
  onEnterSubmit,
  placeholder = "0.00",
  className = "",
  autoFocus = false,
  allowEmptyAsZero = true,
  ariaLabel,
  autoSize = false,
  inputRef,
}: MoneyInputProps) {
  const currency = getCurrencyInfo(formatSettings.currencyCode);
  const numSpec = getNumberFormatSpec(formatSettings.numberFormat);

  const [text, setText] = useState(() =>
    initialText !== undefined
      ? initialText
      : valueMilliunits === 0n
        ? ""
        : milliunitsToInputString(valueMilliunits, currency.decimals),
  );
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState(false);
  const skipNextBlurCommitRef = useRef(false);
  const hasInitialTextRef = useRef(initialText !== undefined);

  useEffect(() => {
    if (focused || hasInitialTextRef.current) return;
    setText(
      valueMilliunits === 0n
        ? ""
        : milliunitsToInputString(valueMilliunits, currency.decimals),
    );
    setError(false);
  }, [valueMilliunits, currency.decimals, focused]);

  const evaluateText = (): { ok: true; value: bigint } | { ok: false } => {
    const trimmed = text.trim();
    if (!trimmed) {
      if (allowEmptyAsZero) {
        setError(false);
        return { ok: true, value: 0n };
      }
      return { ok: false };
    }
    try {
      const evaluated = evaluateMoneyExpression(trimmed, {
        decimalSeparator: numSpec.decimalSeparator,
        decimals: currency.decimals,
      });
      setError(false);
      setText(
        evaluated === 0n
          ? ""
          : milliunitsToInputString(evaluated, currency.decimals),
      );
      return { ok: true, value: evaluated };
    } catch {
      setError(true);
      return { ok: false };
    }
  };

  const commit = (): { ok: true; value: bigint } | { ok: false } => {
    const res = evaluateText();
    if (res.ok) {
      onCommit(res.value);
    }
    return res;
  };

  const inputClassName = twMerge(
    "tabular-nums text-right outline-none transition-colors",
    autoSize ? "col-start-1 row-start-1 w-full min-w-0 text-center" : "",
    className,
    error
      ? "border-red-500 bg-red-50 text-red-700 ring-1 ring-red-400"
      : "",
  );

  const inputElement = (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      value={text}
      placeholder={placeholder}
      onFocus={(e) => {
        setFocused(true);
        if (hasInitialTextRef.current) {
          hasInitialTextRef.current = false;
          const len = e.currentTarget.value.length;
          e.currentTarget.setSelectionRange(len, len);
        } else {
          e.currentTarget.select();
        }
      }}
      onChange={(e) => {
        const nextText = e.target.value;
        setText(nextText);
        if (error) setError(false);
        if (onLiveChange) {
          const trimmed = nextText.trim();
          if (!trimmed) {
            if (allowEmptyAsZero) onLiveChange(0n);
          } else {
            try {
              onLiveChange(
                evaluateMoneyExpression(trimmed, {
                  decimalSeparator: numSpec.decimalSeparator,
                  decimals: currency.decimals,
                }),
              );
            } catch {
              // Wait until user completes typing expression
            }
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        if (skipNextBlurCommitRef.current) {
          skipNextBlurCommitRef.current = false;
          return;
        }
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const metaOrCtrl = e.metaKey || e.ctrlKey;
          if (onEnterSubmit) {
            const res = evaluateText();
            if (res.ok) {
              skipNextBlurCommitRef.current = true;
              onCommit(res.value);
              onEnterSubmit(res.value, metaOrCtrl);
            }
            e.stopPropagation();
            return;
          }
          if (onCommitAndNavigate) {
            const res = evaluateText();
            if (res.ok) {
              skipNextBlurCommitRef.current = true;
              onCommitAndNavigate(res.value, "enter");
            }
            e.stopPropagation();
            return;
          }
          commit();
        } else if (e.key === "Tab" && onCommitAndNavigate) {
          e.preventDefault();
          const res = evaluateText();
          if (res.ok) {
            skipNextBlurCommitRef.current = true;
            onCommitAndNavigate(res.value, e.shiftKey ? "shift-tab" : "tab");
          }
          e.stopPropagation();
        } else if (e.key === "Escape") {
          e.preventDefault();
          skipNextBlurCommitRef.current = true;
          setError(false);
          setText(
            valueMilliunits === 0n
              ? ""
              : milliunitsToInputString(valueMilliunits, currency.decimals),
          );
          onCancel?.();
        }
      }}
      className={inputClassName}
    />
  );

  if (!autoSize) {
    return inputElement;
  }

  return (
    <span className="inline-grid max-w-[calc(100%-3rem)] items-center">
      <span
        aria-hidden="true"
        className={twMerge(
          "pointer-events-none invisible col-start-1 row-start-1 overflow-hidden px-1 whitespace-pre select-none tabular-nums",
          className,
        )}
      >
        {text || placeholder}
      </span>
      {inputElement}
    </span>
  );
}
