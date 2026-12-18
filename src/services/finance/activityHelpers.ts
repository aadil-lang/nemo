import {
  BankAccount,
  CurrencyCode,
  SavingsGoal,
  Transaction,
  TransactionNature,
} from '../../types/domain';
import { formatLocalDate, formatMoney } from '../globalisation/locale';

export type ActivityFilterKey = 'all' | 'expenses' | 'income' | 'transfers' | 'savings';

export const ACTIVITY_FILTER_OPTIONS: Array<{ value: ActivityFilterKey; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'expenses', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfers', label: 'Transfers' },
  { value: 'savings', label: 'Savings' },
];

export interface TransactionDateGroup {
  dateKey: string;
  title: string;
  transactions: Transaction[];
}

export interface TransactionDetailField {
  label: string;
  value: string;
}

export interface TransactionDetailModel {
  id: string;
  description: string;
  category: string;
  amountFormatted: string;
  isPositive: boolean;
  nature: TransactionNature;
  natureBadgeLabel: string | null;
  provenance: Transaction['provenance'];
  fields: TransactionDetailField[];
}

export function matchesActivityFilter(tx: Transaction, filter: ActivityFilterKey): boolean {
  const nature: TransactionNature = tx.transactionNature ?? 'standard';
  switch (filter) {
    case 'all':
      return true;
    case 'expenses':
      return tx.kind === 'expense' && nature === 'standard';
    case 'income':
      return tx.kind === 'income' && nature === 'standard';
    case 'transfers':
      return nature === 'internal_transfer' || nature === 'credit_card_repayment';
    case 'savings':
      return nature === 'savings_contribution';
    default:
      return true;
  }
}

export function getTransactionNatureLabel(nature?: TransactionNature): string | null {
  switch (nature) {
    case 'refund':
      return 'Refund';
    case 'internal_transfer':
      return 'Transfer';
    case 'savings_contribution':
      return 'Savings';
    case 'credit_card_repayment':
      return 'Card Repay';
    case 'standard':
    default:
      return null;
  }
}

export function getTransactionNatureDescription(tx: Transaction): string {
  const nature: TransactionNature = tx.transactionNature ?? 'standard';
  switch (nature) {
    case 'refund':
      return 'Refund';
    case 'internal_transfer':
      return 'Internal Transfer';
    case 'savings_contribution':
      return 'Savings Contribution';
    case 'credit_card_repayment':
      return 'Credit Card Repayment';
    case 'standard':
    default:
      return tx.kind === 'income' ? 'Income' : 'Expense';
  }
}

export function getTransactionSignedAmount(tx: Transaction): number {
  return tx.kind === 'income' ? tx.amount : -tx.amount;
}

export function formatDateKeyInTimeZone(date: Date, timeZone?: string): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback to UTC ISO slice when an invalid timezone is provided
  }
  return date.toISOString().slice(0, 10);
}

function getPreviousCalendarDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return dateKey;
  }
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

export function formatDateGroupHeading(
  dateKey: string,
  options: { locale: string; timeZone?: string; referenceDate?: Date },
): string {
  const ref = options.referenceDate ?? new Date();
  const todayKey = formatDateKeyInTimeZone(ref, options.timeZone);
  const yesterdayKey = getPreviousCalendarDateKey(todayKey);

  if (dateKey === todayKey) return 'Today';
  if (dateKey === yesterdayKey) return 'Yesterday';

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return dateKey;
  }

  try {
    const todayYear = todayKey.slice(0, 4);
    const sameYear = dateKey.slice(0, 4) === todayYear;
    const parsed = new Date(`${dateKey}T12:00:00Z`);
    return new Intl.DateTimeFormat(options.locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: sameYear ? undefined : 'numeric',
      timeZone: 'UTC',
    }).format(parsed);
  } catch {
    return dateKey;
  }
}

export function groupTransactionsByDate(
  transactions: Transaction[],
  options: { locale: string; timeZone?: string; referenceDate?: Date },
): TransactionDateGroup[] {
  const sorted = [...transactions].sort((a, b) => {
    const byOccurred = b.occurredAt.localeCompare(a.occurredAt);
    if (byOccurred !== 0) return byOccurred;
    return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
  });

  const groups: TransactionDateGroup[] = [];
  const groupMap = new Map<string, TransactionDateGroup>();

  for (const tx of sorted) {
    const dateKey = tx.occurredAt.slice(0, 10);
    let group = groupMap.get(dateKey);
    if (!group) {
      group = {
        dateKey,
        title: formatDateGroupHeading(dateKey, options),
        transactions: [],
      };
      groupMap.set(dateKey, group);
      groups.push(group);
    }
    group.transactions.push(tx);
  }

  return groups;
}

export function buildTransactionDetailModel(
  tx: Transaction,
  context: {
    accounts: BankAccount[];
    savingsGoals: SavingsGoal[];
    transactions: Transaction[];
    currency: CurrencyCode;
    locale: string;
  },
): TransactionDetailModel {
  const nature: TransactionNature = tx.transactionNature ?? 'standard';
  const signedAmount = getTransactionSignedAmount(tx);
  const amountFormatted = formatMoney(signedAmount, context.currency, context.locale, {
    showSign: true,
  });

  const sourceAccount = tx.accountId
    ? context.accounts.find((a) => a.id === tx.accountId)
    : undefined;
  const destinationAccount = tx.destinationAccountId
    ? context.accounts.find((a) => a.id === tx.destinationAccountId)
    : undefined;
  const linkedGoal = tx.savingsGoalId
    ? context.savingsGoals.find((g) => g.id === tx.savingsGoalId)
    : undefined;
  const refundedTx = tx.originalTransactionId
    ? context.transactions.find((candidate) => candidate.id === tx.originalTransactionId)
    : undefined;

  const fields: TransactionDetailField[] = [
    { label: 'Category', value: tx.category },
    { label: 'Direction', value: tx.kind === 'income' ? 'Money in' : 'Money out' },
    { label: 'Type', value: getTransactionNatureDescription(tx) },
    { label: 'Transaction date', value: formatLocalDate(tx.occurredAt, context.locale) },
  ];

  if (tx.postedAt) {
    fields.push({ label: 'Posting date', value: formatLocalDate(tx.postedAt, context.locale) });
  }

  if (tx.merchant && tx.merchant.trim() && tx.merchant.trim() !== tx.description.trim()) {
    fields.push({ label: 'Merchant', value: tx.merchant.trim() });
  }

  if (tx.accountId) {
    fields.push({
      label: 'Source account',
      value: sourceAccount ? sourceAccount.name : 'Linked account',
    });
  }

  if (
    (nature === 'internal_transfer' || nature === 'credit_card_repayment') &&
    tx.destinationAccountId
  ) {
    fields.push({
      label: 'Destination account',
      value: destinationAccount ? destinationAccount.name : 'Linked destination account',
    });
  }

  if (nature === 'savings_contribution' && tx.savingsGoalId) {
    fields.push({
      label: 'Linked savings goal',
      value: linkedGoal ? linkedGoal.title : 'Savings goal',
    });
  }

  if (nature === 'refund' && tx.originalTransactionId) {
    fields.push({
      label: 'Original expense',
      value: refundedTx
        ? `${refundedTx.description} (${formatMoney(refundedTx.amount, context.currency, context.locale)})`
        : 'Linked original expense',
    });
  }

  return {
    id: tx.id,
    description: tx.description,
    category: tx.category,
    amountFormatted,
    isPositive: tx.kind === 'income',
    nature,
    natureBadgeLabel: getTransactionNatureLabel(nature),
    provenance: tx.provenance,
    fields,
  };
}
