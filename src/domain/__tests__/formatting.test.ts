import { describe, expect, it } from "vitest";
import { formatDate, formatMoney } from "../formatting";

describe("locale currency, number, and date formatting (FR-004, NFR-013)", () => {
  const sample = 123456780n; // 123,456.78

  it("formats all 8 number formats accurately", () => {
    const base = { currencyCode: "USD", currencyPlacement: "hidden" as const };
    expect(formatMoney(sample, { ...base, numberFormat: "comma_dot" })).toBe("123,456.78");
    expect(formatMoney(sample, { ...base, numberFormat: "dot_comma" })).toBe("123.456,78");
    expect(formatMoney(sample, { ...base, numberFormat: "space_dot" })).toBe("123 456.78");
    expect(formatMoney(sample, { ...base, numberFormat: "apostrophe_dot" })).toBe("123'456.78");
    expect(formatMoney(sample, { ...base, numberFormat: "space_dash" })).toBe("123 456-78");
    expect(formatMoney(sample, { ...base, numberFormat: "space_comma" })).toBe("123 456,78");
    expect(formatMoney(sample, { ...base, numberFormat: "comma_slash" })).toBe("123,456/78");
    expect(formatMoney(sample, { ...base, numberFormat: "indian_comma_dot" })).toBe("1,23,456.78");
  });

  it("formats currency placement and 0/2/3 decimal currencies", () => {
    expect(
      formatMoney(-50250n, {
        currencyCode: "USD",
        currencyPlacement: "before",
        numberFormat: "comma_dot",
      }),
    ).toBe("-$50.25");

    expect(
      formatMoney(50250n, {
        currencyCode: "EUR",
        currencyPlacement: "after",
        numberFormat: "dot_comma",
      }),
    ).toBe("50,25 €");

    expect(
      formatMoney(1500000n, {
        currencyCode: "JPY",
        currencyPlacement: "before",
        numberFormat: "comma_dot",
      }),
    ).toBe("¥1,500");

    expect(
      formatMoney(12345n, {
        currencyCode: "KWD",
        currencyPlacement: "after",
        numberFormat: "comma_dot",
      }),
    ).toBe("12.345 KD");
  });

  it("formats all 7 date formats", () => {
    const d = "2026-12-09";
    expect(formatDate(d, "YYYY/MM/DD")).toBe("2026/12/09");
    expect(formatDate(d, "YYYY-MM-DD")).toBe("2026-12-09");
    expect(formatDate(d, "DD-MM-YYYY")).toBe("09-12-2026");
    expect(formatDate(d, "DD/MM/YYYY")).toBe("09/12/2026");
    expect(formatDate(d, "DD.MM.YYYY")).toBe("09.12.2026");
    expect(formatDate(d, "MM/DD/YYYY")).toBe("12/09/2026");
    expect(formatDate(d, "YYYY.MM.DD")).toBe("2026.12.09");
  });
});
