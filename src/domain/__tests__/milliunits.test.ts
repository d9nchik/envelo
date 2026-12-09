import { describe, expect, it } from "vitest";
import {
  evaluateMoneyExpression,
  milliunitsToInputString,
  parseMilliunits,
  serializeMilliunits,
} from "../milliunits";

describe("milliunits & inline math parser (FR-016, NFR-001)", () => {
  it("parses and serializes exact BigInt milliunits", () => {
    expect(serializeMilliunits(12340n)).toBe("12340");
    expect(parseMilliunits("-50000")).toBe(-50000n);
    expect(parseMilliunits(0)).toBe(0n);
    expect(() => parseMilliunits("12.34")).toThrow();
  });

  it("evaluates inline arithmetic without floating point drift", () => {
    expect(evaluateMoneyExpression("120+45.50")).toBe(165500n);
    expect(evaluateMoneyExpression("50*3")).toBe(150000n);
    expect(evaluateMoneyExpression("10x2.5")).toBe(25000n);
    expect(evaluateMoneyExpression("100/3")).toBe(33330n);
    expect(evaluateMoneyExpression("(100/3)*3")).toBe(100000n);
    expect(evaluateMoneyExpression("0.1 + 0.2")).toBe(300n);
    expect(evaluateMoneyExpression("-25.75 + 10")).toBe(-15750n);
    expect(evaluateMoneyExpression("1,234.56 + 0.44")).toBe(1235000n);
  });

  it("respects 0-decimal and 3-decimal currency precision", () => {
    expect(evaluateMoneyExpression("100/3", { decimals: 0 })).toBe(33000n);
    expect(evaluateMoneyExpression("100/3", { decimals: 3 })).toBe(33333n);
    expect(evaluateMoneyExpression("12,50 + 7,25", { decimalSeparator: "," })).toBe(
      19750n,
    );
  });

  it("formats editable input strings accurately", () => {
    expect(milliunitsToInputString(1234500n, 2)).toBe("1234.50");
    expect(milliunitsToInputString(-50000n, 2)).toBe("-50.00");
    expect(milliunitsToInputString(50000n, 0)).toBe("50");
    expect(milliunitsToInputString(12345n, 3)).toBe("12.345");
  });

  it("rejects invalid expressions and division by zero", () => {
    expect(() => evaluateMoneyExpression("10/0")).toThrow();
    expect(() => evaluateMoneyExpression("alert(1)")).toThrow();
    expect(() => evaluateMoneyExpression("(10+5")).toThrow();
  });
});
