import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildZipArchive, extractZipArchive } from "../zip";
import {
  encodePlanBackupGzip,
  parsePlanBackupBuffer,
  PLAN_BACKUP_FORMAT,
  PLAN_BACKUP_SCHEMA_VERSION,
  summarizePlanBackup,
  type PlanBackupV1,
} from "../plan-backup";
import {
  parseYnabExportZip,
  parseYnabMoneyToMilliunits,
  toYnabImportPreviewDTO,
} from "../ynab-import";

/** Helper to construct a DEFLATE-compressed ZIP archive (matching real YNAB exports). */
function buildDeflateZip(entries: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const rawBytes = encoder.encode(entry.content);
    const compBuf = deflateRawSync(rawBytes);
    const compBytes = new Uint8Array(compBuf.buffer, compBuf.byteOffset, compBuf.byteLength);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 8, true); // DEFLATE
    lv.setUint32(14, 0, true); // skip CRC check (0)
    lv.setUint32(18, compBytes.length, true);
    lv.setUint32(22, rawBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, compBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true); // DEFLATE
    cv.setUint32(16, 0, true);
    cv.setUint32(20, compBytes.length, true);
    cv.setUint32(24, rawBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + compBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + eocd.length);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

describe("Portability: ZIP Extractor, JSON Backup (FR-126) & YNAB ZIP Parser (FR-116)", () => {
  it("extracts both STORE and DEFLATE ZIP archives cleanly", () => {
    const storeZip = buildZipArchive([
      { name: "hello.txt", content: "Hello Envelo!" },
      { name: "data/nested.csv", content: "A,B\n1,2\n" },
    ]);
    const extractedStore = extractZipArchive(storeZip);
    expect(extractedStore).toHaveLength(2);
    expect(new TextDecoder().decode(extractedStore[0]!.bytes)).toBe("Hello Envelo!");
    expect(extractedStore[1]!.name).toBe("data/nested.csv");

    const deflateZip = buildDeflateZip([
      { name: "test.csv", content: "Col1,Col2\nFoo,Bar\n".repeat(50) },
    ]);
    const extractedDeflate = extractZipArchive(deflateZip);
    expect(extractedDeflate).toHaveLength(1);
    expect(new TextDecoder().decode(extractedDeflate[0]!.bytes)).toBe(
      "Col1,Col2\nFoo,Bar\n".repeat(50),
    );
  });

  it("FR-126: validates, gzip-encodes, parses, and summarizes lossless PlanBackupV1", () => {
    const sample: PlanBackupV1 = {
      format: PLAN_BACKUP_FORMAT,
      schemaVersion: PLAN_BACKUP_SCHEMA_VERSION,
      exportedAt: "2026-12-10T10:00:00.000Z",
      appVersion: "0.1.0",
      plan: {
        name: "My Household",
        currencyCode: "USD",
        currencyPlacement: "before",
        numberFormat: "comma_dot",
        dateFormat: "MM/DD/YYYY",
        expectedMonthlyIncomeMilliunits: "5000000",
      },
      flagLabels: [{ color: "red", label: "Urgent" }],
      focusedViews: [
        { id: "fv1", name: "Core", icon: null, sortOrder: 0, categoryIds: ["c1"] },
      ],
      accounts: [
        {
          id: "a1",
          name: "Checking",
          note: "Main",
          starred: true,
          closed: false,
          sortOrder: 0,
          accountGroup: "cash",
          accountType: "checking",
          paymentCategoryId: null,
          pairedCategoryId: null,
          interestRateBps: null,
          minimumPaymentMilliunits: null,
          escrowMilliunits: null,
          lastReconciledAt: null,
        },
      ],
      categoryGroups: [
        {
          id: "g_int",
          name: "Internal Master Category",
          isSystem: true,
          systemType: "internal",
          sortOrder: -20,
          collapsed: false,
        },
        {
          id: "g1",
          name: "Bills",
          isSystem: false,
          systemType: null,
          sortOrder: 10,
          collapsed: false,
        },
      ],
      categories: [
        {
          id: "c_rta",
          groupId: "g_int",
          name: "Inflow: Ready to Assign",
          note: "",
          hidden: false,
          sortOrder: 0,
          isCreditCardPayment: false,
          linkedAccountId: null,
          systemType: "rta_inflow",
        },
        {
          id: "c1",
          groupId: "g1",
          name: "Rent",
          note: "",
          hidden: false,
          sortOrder: 10,
          isCreditCardPayment: false,
          linkedAccountId: null,
          systemType: null,
        },
      ],
      targets: [],
      budgetMonths: [{ monthKey: "2026-12", note: "Holiday month" }],
      categoryMonthBudgets: [
        {
          categoryId: "c1",
          monthKey: "2026-12",
          assignedMilliunits: "1500000",
          targetSnoozed: false,
        },
      ],
      payees: [],
      payeeRenamingRules: [],
      transactions: [
        {
          id: "tx1",
          accountId: "a1",
          date: "2026-12-01",
          payeeId: null,
          categoryId: "c_rta",
          memo: "Payday",
          amountMilliunits: "3000000",
          cleared: "cleared",
          approved: true,
          flagColor: "green",
          isSplit: false,
          transferTransactionId: null,
          transferSubTransactionId: null,
          importId: null,
          matchedTransactionId: null,
        },
      ],
      subTransactions: [],
      scheduledTransactions: [],
      scheduledSubTransactions: [],
    };

    const gz = encodePlanBackupGzip(sample);
    expect(gz[0]).toBe(0x1f);
    expect(gz[1]).toBe(0x8b);

    const parsedFromGz = parsePlanBackupBuffer(gz);
    expect(parsedFromGz.plan.name).toBe("My Household");
    expect(parsedFromGz.transactions[0]?.amountMilliunits).toBe("3000000");

    const parsedFromPlain = parsePlanBackupBuffer(
      new TextEncoder().encode(JSON.stringify(sample)),
    );
    const summary = summarizePlanBackup(parsedFromPlain);
    expect(summary.accountCount).toBe(1);
    expect(summary.categoryCount).toBe(1);
    expect(summary.transactionCount).toBe(1);
    expect(summary.warnings).toHaveLength(0);

    // Rejects unsupported schema version
    expect(() =>
      parsePlanBackupBuffer(
        new TextEncoder().encode(JSON.stringify({ ...sample, schemaVersion: 99 })),
      ),
    ).toThrow(/Unsupported backup schema version/i);
  });

  it("FR-116: parses localized YNAB currency strings and DEFLATE YNAB ZIP with splits, paired transfers, CC inference & assignments", () => {
    expect(parseYnabMoneyToMilliunits("$1,234.56")).toBe(1_234_560n);
    expect(parseYnabMoneyToMilliunits("-$45.00")).toBe(-45_000n);
    expect(parseYnabMoneyToMilliunits("1 200,50 ₴")).toBe(1_200_500n);
    expect(parseYnabMoneyToMilliunits("-€42,10")).toBe(-42_100n);

    const planCsv = [
      "Month,Category Group/Category,Category Group,Category,Assigned,Activity,Available",
      "Nov 2026,Bills: Rent,Bills,Rent,$1500.00,-$1500.00,$0.00",
      "Nov 2026,Needs: Groceries,Needs,Groceries,$400.00,-$220.00,$180.00",
      "Nov 2026,Credit Card Payments: Sapphire Visa,Credit Card Payments,Sapphire Visa,$0.00,$100.00,$100.00",
    ].join("\r\n");

    const registerCsv = [
      "Account,Flag,Date,Payee,Category Group/Category,Category Group,Category,Memo,Outflow,Inflow,Cleared",
      "Checking,,11/01/2026,Employer,Inflow: Ready to Assign,Inflow,Ready to Assign,Paycheck,$0.00,$3000.00,Reconciled",
      "Checking,Blue,11/02/2026,Landlord,Bills: Rent,Bills,Rent,Nov rent,$1500.00,$0.00,Cleared",
      "Checking,,11/05/2026,Target,Needs: Groceries,Needs,Groceries,Split (1/2) Food,$75.00,$0.00,Cleared",
      "Checking,,11/05/2026,Target,Bills: Rent,Bills,Rent,Split (2/2) Misc,$25.00,$0.00,Cleared",
      "Sapphire Visa,,11/10/2026,Trader Joe's,Needs: Groceries,Needs,Groceries,,$100.00,$0.00,Cleared",
      "Checking,,11/15/2026,Transfer : Sapphire Visa,,,,Card payment,$100.00,$0.00,Cleared",
      "Sapphire Visa,,11/15/2026,Transfer : Checking,,,,Card payment,$0.00,$100.00,Cleared",
    ].join("\r\n");

    const ynabZip = buildDeflateZip([
      { name: "Family Budget as of 2026-12-01 - Plan.csv", content: "\uFEFF" + planCsv },
      { name: "Family Budget as of 2026-12-01 - Register.csv", content: "\uFEFF" + registerCsv },
    ]);

    const parsed = parseYnabExportZip(ynabZip);
    const preview = toYnabImportPreviewDTO(parsed);

    expect(preview.planName).toBe("Family Budget");
    expect(preview.currencyCode).toBe("USD");
    expect(preview.dateFormat).toBe("MM/DD/YYYY");
    expect(preview.accounts).toHaveLength(2);
    expect(
      preview.accounts.find((a) => a.name === "Sapphire Visa")?.inferredGroup,
    ).toBe("credit");
    expect(
      preview.accounts.find((a) => a.name === "Checking")?.inferredGroup,
    ).toBe("cash");

    // 7 register rows -> 2 split rows collapsed into 1 split tx => 6 transactions total
    expect(preview.transactionCount).toBe(6);
    expect(preview.splitCount).toBe(1);
    expect(preview.transferPairCount).toBe(1);
    expect(preview.assignmentCount).toBe(2);

    const splitTx = parsed.transactions.find((t) => t.isSplit);
    expect(splitTx).toBeDefined();
    expect(splitTx?.amountMilliunits).toBe(-100_000n);
    expect(splitTx?.subTransactions).toHaveLength(2);
    expect(splitTx?.subTransactions[0]?.memo).toBe("Food");
    expect(splitTx?.subTransactions[1]?.memo).toBe("Misc");

    const transferTxs = parsed.transactions.filter(
      (t) => t.pairedTransferTempId !== null,
    );
    expect(transferTxs).toHaveLength(2);
    expect(transferTxs[0]?.pairedTransferTempId).toBe(transferTxs[1]?.tempId);
  });

  it("FR-116: parses YNAB Export Plan ZIP archives containing tab-separated .tsv files (European/UAH comma-decimal format)", () => {
    const planTsv = [
      "Month\tCategory Group/Category\tCategory Group\tCategory\tAssigned\tActivity\tAvailable",
      "Nov 2026\tBills: Rent\tBills\tRent\t25 000,00 ₴\t-25 000,00 ₴\t0,00 ₴",
      "Nov 2026\tNeeds: Groceries\tNeeds\tGroceries\t8 500,50 ₴\t-3 200,25 ₴\t5 300,25 ₴",
    ].join("\r\n");

    const registerTsv = [
      "Account\tFlag\tDate\tPayee\tCategory Group/Category\tCategory Group\tCategory\tMemo\tOutflow\tInflow\tCleared",
      "Monobank UAH\t\t01.11.2026\tEmployer\tInflow: Ready to Assign\tInflow\tReady to Assign\tSalary\t0,00 ₴\t50 000,00 ₴\tReconciled",
      "Monobank UAH\tGreen\t05.11.2026\tSilpo\tNeeds: Groceries\tNeeds\tGroceries\tWeekly shop\t3 200,25 ₴\t0,00 ₴\tCleared",
    ].join("\r\n");

    const tsvZip = buildDeflateZip([
      { name: "My UAH Plan as of 2026-12-10 - Plan.tsv", content: "\uFEFF" + planTsv },
      { name: "My UAH Plan as of 2026-12-10 - Register.tsv", content: "\uFEFF" + registerTsv },
    ]);

    const parsed = parseYnabExportZip(tsvZip);
    const preview = toYnabImportPreviewDTO(parsed);

    expect(preview.planName).toBe("My UAH Plan");
    expect(preview.currencyCode).toBe("UAH");
    expect(preview.currencyPlacement).toBe("after");
    expect(preview.numberFormat).toBe("space_comma");
    expect(preview.dateFormat).toBe("DD.MM.YYYY");
    expect(preview.accounts).toHaveLength(1);
    expect(preview.accounts[0]?.netBalanceMilliunits).toBe("46799750");
    expect(preview.assignmentCount).toBe(2);
    expect(preview.transactionCount).toBe(2);
    expect(parsed.transactions[1]?.date).toBe("2026-11-05");
    expect(parsed.transactions[1]?.amountMilliunits).toBe(-3_200_250n);
  });

  it("FR-116: preserves YNAB Hidden Categories and imports future uncleared rows as Scheduled Transactions (deduplicating future transfers)", () => {
    const planTsv = [
      "Month\tCategory Group/Category\tCategory Group\tCategory\tAssigned\tActivity\tAvailable",
      "Nov 2026\tBills: Rent\tBills\tRent\t$1000.00\t-$1000.00\t$0.00",
      "Nov 2026\tHidden Categories: Old Gym\tHidden Categories\tOld Gym\t$50.00\t-$50.00\t$0.00",
    ].join("\r\n");

    const registerTsv = [
      "Account\tFlag\tDate\tPayee\tCategory Group/Category\tCategory Group\tCategory\tMemo\tOutflow\tInflow\tCleared",
      "Checking\t\t11/01/2026\tEmployer\tInflow: Ready to Assign\tInflow\tReady to Assign\t\t$0.00\t$3000.00\tReconciled",
      "Checking\t\t11/05/2026\tOld Gym LLC\tHidden Categories: Old Gym\tHidden Categories\tOld Gym\tFinal month\t$50.00\t$0.00\tCleared",
      // Future uncleared bill (after export date 2026-12-10)
      "Checking\t\t12/20/2026\tLandlord\tBills: Rent\tBills\tRent\tUpcoming rent\t$1000.00\t$0.00\tUncleared",
      // Future uncleared reciprocal transfer Checking -> Savings
      "Checking\t\t12/25/2026\tTransfer : Savings\t\t\t\tMonthly save\t$400.00\t$0.00\tUncleared",
      "Savings\t\t12/25/2026\tTransfer : Checking\t\t\t\tMonthly save\t$0.00\t$400.00\tUncleared",
    ].join("\r\n");

    const zip = buildDeflateZip([
      { name: "Budget as of 2026-12-10 - Plan.tsv", content: planTsv },
      { name: "Budget as of 2026-12-10 - Register.tsv", content: registerTsv },
    ]);

    // Default mode: scheduled
    const parsed = parseYnabExportZip(zip);
    const preview = toYnabImportPreviewDTO(parsed);

    expect(preview.exportAsOfDate).toBe("2026-12-10");
    expect(parsed.hiddenCategories).toEqual(["Old Gym"]);
    expect(preview.hiddenCategoryCount).toBe(1);
    expect(preview.assignmentCount).toBe(2);

    // Only 2 posted transactions (Nov paycheck + Nov hidden-category Old Gym)
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[1]?.categoryGroupName).toBe("Hidden Categories");
    expect(parsed.transactions[1]?.categoryName).toBe("Old Gym");

    // 2 scheduled items: upcoming Rent + deduplicated single transfer (outflow side on Checking)
    expect(parsed.scheduledTransactions).toHaveLength(2);
    expect(preview.scheduledCount).toBe(2);
    const schedTransfer = parsed.scheduledTransactions.find(
      (s) => s.transferTargetAccountName === "Savings",
    );
    expect(schedTransfer).toBeDefined();
    expect(schedTransfer?.accountName).toBe("Checking");
    expect(schedTransfer?.amountMilliunits).toBe(-400_000n);

    // Account balance excludes future scheduled items: 3000 - 50 = 2950
    const chkAcc = preview.accounts.find((a) => a.name === "Checking");
    expect(chkAcc?.netBalanceMilliunits).toBe("2950000");

    // Skip mode drops future items completely
    const skipped = parseYnabExportZip(zip, { futureTransactionsMode: "skip" });
    expect(skipped.transactions).toHaveLength(2);
    expect(skipped.scheduledTransactions).toHaveLength(0);

    // Regular mode keeps all 5 rows as posted transactions
    const regular = parseYnabExportZip(zip, { futureTransactionsMode: "regular" });
    expect(regular.transactions).toHaveLength(5);
    expect(regular.scheduledTransactions).toHaveLength(0);
  });
});
