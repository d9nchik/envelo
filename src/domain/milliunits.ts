export const ZERO = 0n;
export const MILLI_FACTOR = 1000n;

export function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value;
}

export function maxBigInt(a: bigint, b: bigint): bigint {
  return a >= b ? a : b;
}

export function minBigInt(a: bigint, b: bigint): bigint {
  return a <= b ? a : b;
}

export function serializeMilliunits(value: bigint): string {
  return value.toString();
}

export function parseMilliunits(value: string | bigint | number): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isInteger(value) || !Number.isSafeInteger(value)) {
      throw new Error(`Expected safe integer milliunits, received ${value}`);
    }
    return BigInt(value);
  }
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error(`Invalid serialized milliunits: "${value}"`);
  }
  return BigInt(trimmed);
}

/**
 * Exact rational arithmetic using BigInt so inline calculator expressions
 * (`+`, `-`, `*`, `x`, `/`, parentheses) never suffer from IEEE-754 drift.
 */
interface Rational {
  num: bigint;
  den: bigint;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function makeRational(num: bigint, den: bigint = 1n): Rational {
  if (den === 0n) {
    throw new Error("Division by zero");
  }
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  const g = gcd(num, den);
  return { num: num / g, den: den / g };
}

function addR(a: Rational, b: Rational): Rational {
  return makeRational(a.num * b.den + b.num * a.den, a.den * b.den);
}

function subR(a: Rational, b: Rational): Rational {
  return makeRational(a.num * b.den - b.num * a.den, a.den * b.den);
}

function mulR(a: Rational, b: Rational): Rational {
  return makeRational(a.num * b.num, a.den * b.den);
}

function divR(a: Rational, b: Rational): Rational {
  if (b.num === 0n) {
    throw new Error("Division by zero");
  }
  return makeRational(a.num * b.den, a.den * b.num);
}

type Token =
  | { type: "number"; value: Rational }
  | { type: "op"; value: "+" | "-" | "*" | "/" }
  | { type: "lparen" }
  | { type: "rparen" };

function parseDecimalLiteral(raw: string): Rational {
  const parts = raw.split(".");
  if (parts.length > 2) {
    throw new Error(`Invalid number literal: "${raw}"`);
  }
  const intPart = parts[0] || "0";
  const fracPart = parts[1] || "";
  if (!/^\d+$/.test(intPart) || (fracPart !== "" && !/^\d+$/.test(fracPart))) {
    throw new Error(`Invalid number literal: "${raw}"`);
  }
  const scale = 10n ** BigInt(fracPart.length);
  const num = BigInt(intPart) * scale + (fracPart ? BigInt(fracPart) : 0n);
  return makeRational(num, scale);
}

function tokenizeExpression(input: string, decimalSeparator: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  // Strip currency symbols / whitespace outside numbers carefully
  while (i < input.length) {
    const ch = input[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "+" || ch === "-") {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "*" || ch === "x" || ch === "X" || ch === "×") {
      tokens.push({ type: "op", value: "*" });
      i++;
      continue;
    }
    if (ch === "/" || ch === "÷") {
      tokens.push({ type: "op", value: "/" });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }

    // Number literal (may contain group separators like ',' or "'" and decimal sep)
    if (/\d/.test(ch) || ch === "." || (decimalSeparator === "," && ch === ",")) {
      let raw = "";
      while (i < input.length) {
        const c = input[i]!;
        if (/\d/.test(c) || c === "." || c === "," || c === "'") {
          raw += c;
          i++;
        } else {
          break;
        }
      }
      const normalized = normalizeNumberLiteral(raw, decimalSeparator);
      tokens.push({ type: "number", value: parseDecimalLiteral(normalized) });
      continue;
    }

    throw new Error(`Unexpected character "${ch}" in expression "${input}"`);
  }

  return tokens;
}

function normalizeNumberLiteral(raw: string, decimalSeparator: string): string {
  // Remove apostrophe thousands separators
  const cleaned = raw.replaceAll("'", "");
  const hasDot = cleaned.includes(".");
  const hasComma = cleaned.includes(",");

  if (hasDot && hasComma) {
    // Whichever appears last is the decimal separator
    const lastDot = cleaned.lastIndexOf(".");
    const lastComma = cleaned.lastIndexOf(",");
    if (lastComma > lastDot) {
      return cleaned.replaceAll(".", "").replace(",", ".");
    }
    return cleaned.replaceAll(",", "");
  }

  if (hasComma && !hasDot) {
    const commaCount = (cleaned.match(/,/g) ?? []).length;
    if (decimalSeparator === "," && commaCount === 1) {
      return cleaned.replace(",", ".");
    }
    // Single comma with 1-2 digits after it when user types European decimal
    const afterComma = cleaned.slice(cleaned.lastIndexOf(",") + 1);
    if (commaCount === 1 && afterComma.length > 0 && afterComma.length <= 2) {
      return cleaned.replace(",", ".");
    }
    return cleaned.replaceAll(",", "");
  }

  // Only dots (or neither)
  const dotCount = (cleaned.match(/\./g) ?? []).length;
  if (dotCount > 1) {
    // Multiple dots must be thousand separators (e.g., 1.234.567)
    return cleaned.replaceAll(".", "");
  }
  return cleaned;
}

/**
 * Evaluates a monetary expression (`120+45.50`, `50*3`, `100/3`, `10x2.5`, `-25`)
 * and returns exact BigInt milliunits rounded half-away-from-zero to the currency's
 * minor unit precision (`decimals`: 0, 2, or 3).
 */
export function evaluateMoneyExpression(
  input: string,
  options?: { decimalSeparator?: string; decimals?: 0 | 2 | 3 },
): bigint {
  const trimmed = input.trim();
  if (!trimmed) return 0n;

  const decimalSeparator = options?.decimalSeparator ?? ".";
  const decimals = options?.decimals ?? 2;
  const tokens = tokenizeExpression(trimmed, decimalSeparator);
  if (tokens.length === 0) return 0n;

  let pos = 0;

  function peek(): Token | undefined {
    return tokens[pos];
  }

  function consume(): Token {
    const tok = tokens[pos];
    if (!tok) throw new Error("Unexpected end of expression");
    pos++;
    return tok;
  }

  function parseExpr(): Rational {
    let left = parseTerm();
    while (true) {
      const tok = peek();
      if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
        consume();
        const right = parseTerm();
        left = tok.value === "+" ? addR(left, right) : subR(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): Rational {
    let left = parseUnary();
    while (true) {
      const tok = peek();
      if (tok && tok.type === "op" && (tok.value === "*" || tok.value === "/")) {
        consume();
        const right = parseUnary();
        left = tok.value === "*" ? mulR(left, right) : divR(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(): Rational {
    const tok = peek();
    if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
      consume();
      const val = parseUnary();
      return tok.value === "-" ? makeRational(-val.num, val.den) : val;
    }
    return parsePrimary();
  }

  function parsePrimary(): Rational {
    const tok = peek();
    if (!tok) throw new Error("Unexpected end of expression");
    if (tok.type === "number") {
      consume();
      return tok.value;
    }
    if (tok.type === "lparen") {
      consume();
      const inner = parseExpr();
      const closing = peek();
      if (!closing || closing.type !== "rparen") {
        throw new Error("Missing closing parenthesis");
      }
      consume();
      return inner;
    }
    throw new Error("Unexpected token in expression");
  }

  const result = parseExpr();
  if (pos !== tokens.length) {
    throw new Error("Unexpected trailing tokens in expression");
  }

  return rationalToMilliunits(result, decimals);
}

/**
 * Converts a Rational value in major currency units into BigInt milliunits,
 * rounding half-away-from-zero to the currency's minor unit precision.
 */
function rationalToMilliunits(r: Rational, decimals: 0 | 2 | 3): bigint {
  const minorScale = 10n ** BigInt(decimals); // 1, 100, or 1000
  const milliPerMinor = MILLI_FACTOR / minorScale; // 1000, 10, or 1

  const isNeg = r.num < 0n;
  const absNum = absBigInt(r.num) * minorScale;
  const quotient = absNum / r.den;
  const remainder = absNum % r.den;

  // Half away from zero
  const roundedMinor = remainder * 2n >= r.den ? quotient + 1n : quotient;
  const milli = roundedMinor * milliPerMinor;
  return isNeg ? -milli : milli;
}

/**
 * Formats milliunits as a plain editable numeric string (e.g., `1234.50` or `-50.00`).
 */
export function milliunitsToInputString(
  milliunits: bigint,
  decimals: 0 | 2 | 3 = 2,
): string {
  const isNeg = milliunits < 0n;
  const abs = absBigInt(milliunits);
  const intPart = abs / MILLI_FACTOR;
  const sign = isNeg ? "-" : "";

  if (decimals === 0) {
    return `${sign}${intPart.toString()}`;
  }

  const divisor = 10n ** BigInt(3 - decimals);
  const fracDigits = ((abs % MILLI_FACTOR) / divisor)
    .toString()
    .padStart(decimals, "0");
  return `${sign}${intPart.toString()}.${fracDigits}`;
}
