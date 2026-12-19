import { evaluateMoneyExpression } from "./milliunits";

export interface ParsedImportRow {
  date: string; // YYYY-MM-DD
  payee: string;
  memo: string;
  amountMilliunits: bigint;
  importId: string | null;
  categoryName?: string;
  cleared?: "uncleared" | "cleared";
}

export interface CsvMapping {
  dateCol: number;
  payeeCol: number;
  memoCol?: number;
  amountCol?: number;
  outflowCol?: number;
  inflowCol?: number;
  categoryCol?: number;
  clearedCol?: number;
  hasHeader: boolean;
}

/**
 * Normalizes common bank date strings (`YYYYMMDD`, `YYYY-MM-DD`, `MM/DD/YYYY`, `DD/MM/YYYY`, `MM/DD/YY`) to `YYYY-MM-DD`.
 */
export function normalizeImportDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // YYYYMMDD (OFX/QFX, optionally followed by time like 20261209120000[-5:EST])
  const ofx = /^(\d{4})(\d{2})(\d{2})/.exec(s);
  if (ofx) {
    return `${ofx[1]}-${ofx[2]}-${ofx[3]}`;
  }

  // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (ymd) {
    return `${ymd[1]}-${ymd[2]!.padStart(2, "0")}-${ymd[3]!.padStart(2, "0")}`;
  }

  // MM/DD/YYYY or DD/MM/YYYY (QIF may use apostrophe like 12/09'26)
  const cleaned = s.replace("'", "/");
  const slash = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(cleaned);
  if (slash) {
    let year = Number(slash[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    const p1 = Number(slash[1]);
    const p2 = Number(slash[2]);
    // If first part > 12, it must be DD/MM/YYYY; otherwise default MM/DD/YYYY
    const month = p1 > 12 ? p2 : p1;
    const day = p1 > 12 ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year.toString().padStart(4, "0")}-${month
        .toString()
        .padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
    }
  }

  return null;
}

function parseImportAmount(raw: string, decimals: 0 | 2 | 3 = 2): bigint {
  const cleaned = raw
    .trim()
    .replaceAll("$", "")
    .replaceAll("€", "")
    .replaceAll("£", "")
    .replaceAll("₴", "")
    .replaceAll(" ", "");
  if (!cleaned) return 0n;
  // Handle accounting parentheses like (123.45) -> -123.45
  const paren = /^\((.+)\)$/.exec(cleaned);
  const expr = paren ? `-${paren[1]}` : cleaned;
  return evaluateMoneyExpression(expr, { decimals });
}

/**
 * Parses OFX / QFX (both SGML 1.x and XML 2.x) STMTTRN entries (FR-071).
 */
export function parseOfxQfx(
  content: string,
  decimals: 0 | 2 | 3 = 2,
): ParsedImportRow[] {
  const rows: ParsedImportRow[] = [];
  const blocks = content.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) ?? [];

  const extractTag = (block: string, tag: string): string => {
    const xml = new RegExp(`<${tag}>([^<]*)</${tag}>`, "i").exec(block);
    if (xml) return xml[1]!.trim();
    const sgml = new RegExp(`<${tag}>([^\r\n<]+)`, "i").exec(block);
    return sgml ? sgml[1]!.trim() : "";
  };

  for (const block of blocks) {
    const rawDate = extractTag(block, "DTPOSTED") || extractTag(block, "DTUSER");
    const date = normalizeImportDate(rawDate);
    if (!date) continue;

    const rawAmt = extractTag(block, "TRNAMT");
    if (!rawAmt) continue;
    let amountMilliunits: bigint;
    try {
      amountMilliunits = parseImportAmount(rawAmt, decimals);
    } catch {
      continue;
    }

    const payee = extractTag(block, "NAME") || extractTag(block, "PAYEE") || "";
    const memo = extractTag(block, "MEMO") || "";
    const fitid = extractTag(block, "FITID") || null;

    rows.push({
      date,
      payee,
      memo,
      amountMilliunits,
      importId: fitid ? `OFX:${fitid}` : null,
    });
  }

  return rows;
}

/**
 * Parses Quicken QIF files (FR-071).
 */
export function parseQif(
  content: string,
  decimals: 0 | 2 | 3 = 2,
): ParsedImportRow[] {
  const rows: ParsedImportRow[] = [];
  const records = content.split(/^\^/m);

  for (const rec of records) {
    const lines = rec
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    let rawDate = "";
    let rawAmt = "";
    let payee = "";
    let memo = "";

    for (const line of lines) {
      if (line.startsWith("!")) continue;
      const code = line[0];
      const val = line.slice(1).trim();
      if (code === "D") rawDate = val;
      else if (code === "T" || code === "U") rawAmt = val;
      else if (code === "P") payee = val;
      else if (code === "M") memo = val;
    }

    const date = normalizeImportDate(rawDate);
    if (!date || !rawAmt) continue;

    try {
      const amountMilliunits = parseImportAmount(rawAmt, decimals);
      rows.push({
        date,
        payee,
        memo,
        amountMilliunits,
        importId: `QIF:${date}:${amountMilliunits.toString()}:${payee.slice(0, 32)}`,
      });
    } catch {
      continue;
    }
  }

  return rows;
}

/**
 * Splits RFC-4180 CSV / TSV text into rows of string cells.
 */
export function parseCsvGrid(content: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"' && cell.trim() === "") {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell.trim());
        cell = "";
      } else if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && content[i + 1] === "\n") i++;
        row.push(cell.trim());
        if (row.some((c) => c !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

/**
 * Attempts to auto-detect CSV column mapping from header row.
 */
export function detectCsvMapping(grid: string[][]): CsvMapping {
  const header = (grid[0] ?? []).map((h) => h.toLowerCase());
  const findIdx = (patterns: string[]) =>
    header.findIndex((h) => patterns.some((p) => h.includes(p)));

  const dateCol = Math.max(0, findIdx(["date", "posted", "time"]));
  const payeeCol = findIdx(["payee", "description", "merchant", "name", "narrative"]);
  const memoCol = findIdx(["memo", "note", "reference", "details"]);
  const outflowCol = findIdx(["outflow", "debit", "withdrawal"]);
  const inflowCol = findIdx(["inflow", "credit", "deposit"]);
  const amountCol = findIdx(["amount", "value", "sum"]);
  const categoryCol = findIdx(["category", "subcategory"]);
  const clearedCol = findIdx(["cleared", "status", "reconciled"]);

  const hasHeader = header.some((h) =>
    ["date", "payee", "description", "amount", "outflow", "inflow"].some((k) =>
      h.includes(k),
    ),
  );

  return {
    dateCol,
    payeeCol: payeeCol >= 0 ? payeeCol : Math.min(1, Math.max(0, header.length - 1)),
    memoCol: memoCol >= 0 ? memoCol : undefined,
    amountCol:
      outflowCol >= 0 || inflowCol >= 0
        ? undefined
        : amountCol >= 0
          ? amountCol
          : Math.min(2, Math.max(0, header.length - 1)),
    outflowCol: outflowCol >= 0 ? outflowCol : undefined,
    inflowCol: inflowCol >= 0 ? inflowCol : undefined,
    categoryCol: categoryCol >= 0 ? categoryCol : undefined,
    clearedCol: clearedCol >= 0 ? clearedCol : undefined,
    hasHeader,
  };
}

function parseClearedCell(raw: string): "uncleared" | "cleared" | undefined {
  const v = raw.trim().toLowerCase();
  if (!v) return undefined;
  if (
    v === "c" ||
    v === "cleared" ||
    v === "reconciled" ||
    v === "r" ||
    v === "yes" ||
    v === "true" ||
    v === "1"
  ) {
    return "cleared";
  }
  if (v === "u" || v === "uncleared" || v === "no" || v === "false" || v === "0" || v === "pending") {
    return "uncleared";
  }
  return undefined;
}

export function parseCsvWithMapping(
  grid: string[][],
  mapping: CsvMapping,
  decimals: 0 | 2 | 3 = 2,
): ParsedImportRow[] {
  const startIdx = mapping.hasHeader ? 1 : 0;
  const rows: ParsedImportRow[] = [];

  for (let i = startIdx; i < grid.length; i++) {
    const r = grid[i]!;
    const date = normalizeImportDate(r[mapping.dateCol] ?? "");
    if (!date) continue;

    const payee = r[mapping.payeeCol] ?? "";
    const memo = mapping.memoCol !== undefined ? (r[mapping.memoCol] ?? "") : "";
    const categoryName =
      mapping.categoryCol !== undefined
        ? (r[mapping.categoryCol] ?? "").trim() || undefined
        : undefined;
    const cleared =
      mapping.clearedCol !== undefined
        ? parseClearedCell(r[mapping.clearedCol] ?? "")
        : undefined;

    let amountMilliunits = 0n;
    try {
      if (mapping.outflowCol !== undefined || mapping.inflowCol !== undefined) {
        const outRaw =
          mapping.outflowCol !== undefined ? (r[mapping.outflowCol] ?? "") : "";
        const inRaw =
          mapping.inflowCol !== undefined ? (r[mapping.inflowCol] ?? "") : "";
        const outVal = outRaw ? parseImportAmount(outRaw, decimals) : 0n;
        const inVal = inRaw ? parseImportAmount(inRaw, decimals) : 0n;
        const absOut = outVal < 0n ? -outVal : outVal;
        const absIn = inVal < 0n ? -inVal : inVal;
        amountMilliunits = absIn - absOut;
      } else if (mapping.amountCol !== undefined) {
        amountMilliunits = parseImportAmount(r[mapping.amountCol] ?? "", decimals);
      }
    } catch {
      continue;
    }

    rows.push({
      date,
      payee,
      memo,
      amountMilliunits,
      importId: `CSV:${date}:${amountMilliunits.toString()}:${payee.slice(0, 32)}:${i}`,
      categoryName,
      cleared,
    });
  }

  return rows;
}

export interface RenamingRuleSpec {
  payeeId: string;
  payeeName: string;
  autoCategoryId: string | null;
  matchType: "equals" | "contains" | "starts_with" | "ends_with";
  matchValue: string;
}

/**
 * Matches a raw imported bank description against Payee Renaming Rules (FR-078).
 */
export function matchPayeeRenamingRule(
  rawPayee: string,
  rules: RenamingRuleSpec[],
): RenamingRuleSpec | null {
  const lower = rawPayee.trim().toLowerCase();
  if (!lower) return null;

  for (const rule of rules) {
    const target = rule.matchValue.trim().toLowerCase();
    if (!target) continue;
    switch (rule.matchType) {
      case "equals":
        if (lower === target) return rule;
        break;
      case "contains":
        if (lower.includes(target)) return rule;
        break;
      case "starts_with":
        if (lower.startsWith(target)) return rule;
        break;
      case "ends_with":
        if (lower.endsWith(target)) return rule;
        break;
    }
  }
  return null;
}

export interface MatchCandidateTx {
  id: string;
  date: string;
  amountMilliunits: bigint;
  cleared: "uncleared" | "cleared" | "reconciled";
  importId: string | null;
  matchedTransactionId: string | null;
}

export function dateDistanceDays(a: string, b: string): number {
  const ta = new Date(`${a}T00:00:00Z`).getTime();
  const tb = new Date(`${b}T00:00:00Z`).getTime();
  return Math.abs(Math.round((ta - tb) / (1000 * 60 * 60 * 24)));
}

/**
 * Finds the closest non-imported, non-reconciled, unmatched transaction in the
 * same account with the exact same amount within ±maxDays (default 10).
 * Prefers uncleared rows over already-cleared rows on a date-distance tie.
 */
export function findBestImportMatch<T extends MatchCandidateTx>(
  candidates: T[],
  incoming: { date: string; amountMilliunits: bigint },
  claimedIds?: ReadonlySet<string>,
  maxDays = 10,
): T | null {
  let best: T | null = null;
  let bestDist = Infinity;

  for (const t of candidates) {
    if (t.importId) continue;
    if (t.matchedTransactionId) continue;
    if (claimedIds?.has(t.id)) continue;
    if (t.cleared === "reconciled") continue;
    if (t.amountMilliunits !== incoming.amountMilliunits) continue;

    const dist = dateDistanceDays(t.date, incoming.date);
    if (dist > maxDays) continue;

    if (
      !best ||
      dist < bestDist ||
      (dist === bestDist &&
        t.cleared === "uncleared" &&
        best.cleared !== "uncleared")
    ) {
      best = t;
      bestDist = dist;
    }
  }

  return best;
}
