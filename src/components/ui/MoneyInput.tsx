"use client";

import React, { useEffect, useState } from "react";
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
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  allowEmptyAsZero?: boolean;
  ariaLabel?: string;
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
  placeholder = "0.00",
  className = "",
  autoFocus = false,
  allowEmptyAsZero = true,
  ariaLabel,
}: MoneyInputProps) {
  const currency = getCurrencyInfo(formatSettings.currencyCode);
  const numSpec = getNumberFormatSpec(formatSettings.numberFormat);

  const [text, setText] = useState(() =>
    valueMilliunits === 0n
      ? ""
      : milliunitsToInputString(valueMilliunits, currency.decimals),
  );
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (focused) return;
    setText(
      valueMilliunits === 0n
        ? ""
        : milliunitsToInputString(valueMilliunits, currency.decimals),
    );
    setError(false);
  }, [valueMilliunits, currency.decimals, focused]);

  const commit = () => {
    const trimmed = text.trim();
    if (!trimmed) {
      if (allowEmptyAsZero) {
        setError(false);
        onCommit(0n);
      }
      return;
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
      onCommit(evaluated);
    } catch {
      setError(true);
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      value={text}
      placeholder={placeholder}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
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
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          setError(false);
          setText(
            valueMilliunits === 0n
              ? ""
              : milliunitsToInputString(valueMilliunits, currency.decimals),
          );
          onCancel?.();
        }
      }}
      className={`tabular-nums text-right outline-none transition-colors ${
        error
          ? "border-red-500 bg-red-50 text-red-700 ring-1 ring-red-400"
          : ""
      } ${className}`}
    />
  );
}
