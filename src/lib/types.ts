import type {
  CurrencyPlacement,
  DateFormatId,
  NumberFormatId,
} from "@/domain/formatting";
import type { AccountGroup } from "@/domain/budget-engine";
import type { TargetBehavior, TargetCadence, TargetStatus } from "@/domain/target-engine";

export type AccountType =
  | "checking"
  | "savings"
  | "cash"
  | "credit_card"
  | "line_of_credit"
  | "mortgage"
  | "auto_loan"
  | "student_loan"
  | "personal_loan"
  | "medical_debt"
  | "other_debt"
  | "asset"
  | "liability";

export const ACCOUNT_TYPE_META: Record<
  AccountType,
  { label: string; group: AccountGroup; onBudget: boolean }
> = {
  checking: { label: "Checking", group: "cash", onBudget: true },
  savings: { label: "Savings", group: "cash", onBudget: true },
  cash: { label: "Cash", group: "cash", onBudget: true },
  credit_card: { label: "Credit Card", group: "credit", onBudget: true },
  line_of_credit: { label: "Line of Credit", group: "credit", onBudget: true },
  mortgage: { label: "Mortgage", group: "loan", onBudget: false },
  auto_loan: { label: "Auto Loan", group: "loan", onBudget: false },
  student_loan: { label: "Student Loan", group: "loan", onBudget: false },
  personal_loan: { label: "Personal Loan", group: "loan", onBudget: false },
  medical_debt: { label: "Medical Debt", group: "loan", onBudget: false },
  other_debt: { label: "Other Debt", group: "loan", onBudget: false },
  asset: { label: "Asset", group: "tracking", onBudget: false },
  liability: { label: "Liability", group: "tracking", onBudget: false },
};

export interface PlanDTO {
  id: string;
  name: string;
  currencyCode: string;
  currencyPlacement: CurrencyPlacement;
  numberFormat: NumberFormatId;
  dateFormat: DateFormatId;
  expectedMonthlyIncomeMilliunits: string;
  isArchived: boolean;
  createdAt: string;
}

export interface SidebarAccountDTO {
  id: string;
  name: string;
  note: string;
  starred: boolean;
  closed: boolean;
  accountGroup: AccountGroup;
  accountType: AccountType;
  onBudget: boolean;
  paymentCategoryId: string | null;
  lastReconciledAt: string | null;
  clearedBalance: string;
  unclearedBalance: string;
  workingBalance: string;
}

export interface TargetDTO {
  id: string;
  categoryId: string;
  cadence: TargetCadence;
  behavior: TargetBehavior;
  targetAmountMilliunits: string;
  dayOfMonth: number | null;
  isLastDayOfMonth: boolean;
}

export interface CategoryBudgetRowDTO {
  id: string;
  groupId: string;
  name: string;
  note: string;
  hidden: boolean;
  sortOrder: number;
  isCreditCardPayment: boolean;
  linkedAccountId: string | null;
  carryover: string;
  assigned: string;
  cashActivity: string;
  creditActivity: string;
  activity: string;
  available: string;
  cashOverspent: string;
  creditOverspent: string;
  target: TargetDTO | null;
  targetEval: {
    hasTarget: boolean;
    status: TargetStatus;
    totalToAssign: string;
    assignedSoFar: string;
    toGo: string;
    underfunded: string;
    progressPct: number;
    spentMilliunits: string;
  };
}

export interface CategoryGroupBudgetDTO {
  id: string;
  name: string;
  isSystem: boolean;
  systemType: "internal" | "credit_card_payments" | "hidden" | null;
  sortOrder: number;
  collapsed: boolean;
  assigned: string;
  activity: string;
  available: string;
  categories: CategoryBudgetRowDTO[];
}

export interface BudgetMonthViewDTO {
  planId: string;
  monthKey: string;
  monthNote: string;
  maxAccessibleMonth: string;
  readyToAssign: string;
  rtaBreakdown: {
    leftOverFromPreviousMonth: string;
    inflowsInCurrentMonth: string;
    cashOverspendingInPreviousMonth: string;
    assignedInCurrentMonth: string;
    assignedInFuture: string;
    totalReadyToAssign: string;
  };
  monthSummary: {
    leftOverFromLastMonth: string;
    assignedInMonth: string;
    activityInMonth: string;
    availableInMonth: string;
  };
  groups: CategoryGroupBudgetDTO[];
  futureAssignedByMonth: Array<{ monthKey: string; assigned: string }>;
}

export interface SubTransactionDTO {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  payeeId: string | null;
  payeeName: string | null;
  memo: string;
  amountMilliunits: string;
  transferTransactionId: string | null;
}

export interface TransactionRowDTO {
  id: string;
  accountId: string;
  accountName: string;
  accountOnBudget: boolean;
  date: string;
  payeeId: string | null;
  payeeName: string | null;
  isTransfer: boolean;
  transferAccountId: string | null;
  categoryId: string | null;
  categoryName: string | null;
  memo: string;
  amountMilliunits: string;
  cleared: "uncleared" | "cleared" | "reconciled";
  approved: boolean;
  flagColor: "red" | "orange" | "yellow" | "green" | "blue" | "purple" | null;
  isSplit: boolean;
  runningBalance?: string;
  subTransactions: SubTransactionDTO[];
}

export interface PayeeOptionDTO {
  id: string;
  name: string;
  isTransferPayee: boolean;
  transferAccountId: string | null;
  autoCategoryId: string | null;
}

export interface CategoryOptionDTO {
  id: string;
  groupId: string;
  groupName: string;
  name: string;
  isRta: boolean;
  isCreditCardPayment: boolean;
  hidden: boolean;
}
