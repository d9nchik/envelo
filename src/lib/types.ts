import type {
  CurrencyPlacement,
  DateFormatId,
  NumberFormatId,
} from "@/domain/formatting";
import type { AccountGroup } from "@/domain/budget-engine";
export type { AccountGroup };
import type { TargetBehavior, TargetCadence, TargetStatus } from "@/domain/target-engine";
import type { ScheduledFrequency } from "@/domain/scheduled-dates";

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

export type FlagColor = "red" | "orange" | "yellow" | "green" | "blue" | "purple";

export const FLAG_COLORS: readonly FlagColor[] = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
];

export const DEFAULT_FLAG_LABELS: Record<FlagColor, string> = {
  red: "Red",
  orange: "Orange",
  yellow: "Yellow",
  green: "Green",
  blue: "Blue",
  purple: "Purple",
};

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
  sortOrder?: number;
  accountGroup: AccountGroup;
  accountType: AccountType;
  onBudget: boolean;
  paymentCategoryId: string | null;
  pairedCategoryId?: string | null;
  interestRateBps: number | null;
  minimumPaymentMilliunits: string | null;
  escrowMilliunits?: string | null;
  lastReconciledAt: string | null;
  clearedBalance: string;
  unclearedBalance: string;
  workingBalance: string;
  attentionCount?: number;
}

export interface TargetDTO {
  id: string;
  categoryId: string;
  cadence: TargetCadence;
  behavior: TargetBehavior;
  targetAmountMilliunits: string;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  isLastDayOfMonth: boolean;
  dueDate: string | null;
  repeatEveryN: number | null;
  repeatUnit: "month" | "year" | null;
}

export type AutoAssignStrategy =
  | "underfunded"
  | "assigned_last_month"
  | "spent_last_month"
  | "average_assigned"
  | "average_spent"
  | "paid_last_month"
  | "average_paid"
  | "reduce_overfunding"
  | "reset_available"
  | "reset_assigned";

export interface CategoryAutoAssignMetricsDTO {
  underfunded: string;
  assignedLastMonth: string;
  spentLastMonth: string;
  averageAssigned: string;
  averageSpent: string;
  paidLastMonth?: string;
  averagePaid?: string;
  reduceOverfundingDelta: string;
  resetAvailableDelta: string;
  resetAssignedDelta: string;
}

export interface CreditCardCategoryDetailsDTO {
  currentBalance: string;
  priorBalance: string;
  spendingOutflows: string;
  interestCharges: string;
  paymentsInflows: string;
  debtBalance: string;
  paymentShortfall: string;
  paidLastMonth: string;
  averagePaid: string;
  isPaidInFull: boolean;
}

export interface PairedLoanSummaryDTO {
  accountId: string;
  accountName: string;
  workingBalance: string;
  interestRateBps: number | null;
  minimumPaymentMilliunits: string | null;
  escrowMilliunits: string | null;
}

export interface CategoryScheduledItemDTO {
  id: string;
  date: string;
  payeeName: string | null;
  amountMilliunits: string;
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
  targetSnoozed: boolean;
  scheduledOutflows: string;
  scheduledCount?: number;
  scheduledItems?: CategoryScheduledItemDTO[];
  ccDetails?: CreditCardCategoryDetailsDTO | null;
  pairedLoan?: PairedLoanSummaryDTO | null;
  target: TargetDTO | null;
  targetEval: {
    hasTarget: boolean;
    status: TargetStatus;
    totalToAssign: string;
    assignedSoFar: string;
    toGo: string;
    underfunded: string;
    scheduledNeed: string;
    progressPct: number;
    spentMilliunits: string;
    isEventually?: boolean;
    occurrencesInMonth?: number;
    cycleTarget?: string;
    cycleFunded?: string;
    cycleToGo?: string;
    cycleProgressPct?: number;
    cycleDueDate?: string | null;
  };
  autoAssign: CategoryAutoAssignMetricsDTO;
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

export interface FocusedViewDTO {
  id: string;
  name: string;
  icon: string | null;
  sortOrder: number;
  categoryIds: string[];
}

export interface UncategorizedMonthDTO {
  count: number;
  cashActivity: string;
  creditActivity: string;
  activity: string;
  available: string;
  cashOverspent: string;
  creditOverspent: string;
}

export interface StealingFromFutureDTO {
  stealingAmount: string;
  firstNegativeMonth: string;
  worstNegativeMonth: string;
  worstNegativeRta: string;
  affectedMonthCount: number;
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
  costToBeMe: {
    targetsThisMonth: string;
    targetsNextMonth: string;
    expectedMonthlyIncome: string;
  };
  uncategorized: UncategorizedMonthDTO;
  stealingFromFuture: StealingFromFutureDTO | null;
  daysOfBuffering: number | null;
  groups: CategoryGroupBudgetDTO[];
  hiddenCategories: {
    assigned: string;
    activity: string;
    available: string;
    categories: CategoryBudgetRowDTO[];
  };
  focusedViews: FocusedViewDTO[];
  futureAssignedByMonth: Array<{ monthKey: string; assigned: string }>;
}

export interface MoneyMoveLogDTO {
  id: string;
  timestamp: string;
  monthKey: string;
  moveType: "assigned" | "removed" | "moved" | "auto_assigned";
  method: string | null;
  sourceCategoryId: string | null;
  sourceCategoryName: string;
  targetCategoryId: string | null;
  targetCategoryName: string;
  amountMilliunits: string;
  batchId: string | null;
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

export interface TransactionAttachmentDTO {
  id: string;
  transactionId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  createdAt: string;
}

export interface TransactionRowDTO {
  id: string;
  accountId: string;
  accountName: string;
  accountGroup?: AccountGroup;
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
  flagColor: FlagColor | null;
  isSplit: boolean;
  matchedTransactionId: string | null;
  runningBalance?: string;
  subTransactions: SubTransactionDTO[];
  attachments: TransactionAttachmentDTO[];
}

export type PlanRole = "owner" | "editor" | "viewer";

export interface PlanMemberDTO {
  userId: string;
  email: string;
  displayName: string;
  role: PlanRole;
  isPlanOwner: boolean;
  joinedAt: string;
}

export interface PlanInvitationDTO {
  id: string;
  email: string;
  role: PlanRole;
  createdAt: string;
}

export interface ApiTokenDTO {
  id: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export type PayeeAutoCategorizeMode = "history" | "fixed" | "disabled";

export interface ScheduledTransactionDTO {
  id: string;
  accountId: string;
  accountName: string;
  nextOccurrenceDate: string;
  frequency: ScheduledFrequency;
  payeeId: string | null;
  payeeName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  memo: string;
  amountMilliunits: string;
  flagColor: FlagColor | null;
  isSplit?: boolean;
  subTransactions?: SubTransactionDTO[];
}

export interface PayeeOptionDTO {
  id: string;
  name: string;
  isTransferPayee: boolean;
  transferAccountId: string | null;
  autoCategoryId: string | null;
  autoCategorizeMode?: PayeeAutoCategorizeMode;
  inferredCategoryId?: string | null;
  inferredCategoryName?: string | null;
  effectiveAutoCategoryId?: string | null;
}

export interface PayeeRenamingRuleDTO {
  id: string;
  payeeId: string;
  matchType: "equals" | "contains" | "starts_with" | "ends_with";
  matchValue: string;
}

export interface PayeeDetailDTO {
  id: string;
  name: string;
  isTransferPayee: boolean;
  transferAccountId: string | null;
  autoCategoryId: string | null;
  autoCategorizeMode?: PayeeAutoCategorizeMode;
  inferredCategoryId?: string | null;
  inferredCategoryName?: string | null;
  effectiveAutoCategoryId?: string | null;
  includeInList: boolean;
  transactionCount: number;
  rules: PayeeRenamingRuleDTO[];
}

export interface CategoryOptionDTO {
  id: string;
  groupId: string;
  groupName: string;
  name: string;
  isRta: boolean;
  isCreditCardPayment: boolean;
  hidden: boolean;
  availableMilliunits?: string;
  cashOverspentMilliunits?: string;
  creditOverspentMilliunits?: string;
}
