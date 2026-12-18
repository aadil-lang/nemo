import { formatLocalDate, formatMoney } from '../globalisation/locale';
import { CurrencyCode, PendingMutationProposal } from '../../types/domain';

export interface ProposalDetail {
  label: string;
  value: string;
}

export interface ProposalPresentation {
  title: string;
  operationLabel: string;
  details: ProposalDetail[];
  omittedFields: string[];
}

const CURRENCIES: CurrencyCode[] = ['INR', 'USD', 'EUR', 'GBP', 'SGD', 'AED', 'AUD', 'CAD'];

function text(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function amount(payload: Record<string, unknown>): number | null {
  const value = payload.amount ?? payload.monthlyLimit ?? payload.targetAmount;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function currency(payload: Record<string, unknown>, fallback: CurrencyCode): CurrencyCode {
  const value = payload.currency;
  return typeof value === 'string' && CURRENCIES.includes(value as CurrencyCode)
    ? (value as CurrencyCode)
    : fallback;
}

function addDetail(details: ProposalDetail[], label: string, value: string | null) {
  if (value) details.push({ label, value });
}

export function buildProposalPresentation(
  proposal: PendingMutationProposal,
  fallbackCurrency: CurrencyCode,
  locale = 'en-IN',
): ProposalPresentation {
  const payload = proposal.payload ?? {};
  const details: ProposalDetail[] = [];
  const omittedFields: string[] = [];
  const code = currency(payload, fallbackCurrency);
  const value = amount(payload);
  const formattedAmount = value === null ? null : formatMoney(value, code, locale);

  if (proposal.type === 'create_expense') {
    addDetail(details, 'Amount', formattedAmount);
    addDetail(details, 'Description', text(payload, 'description'));
    addDetail(details, 'Category', text(payload, 'category'));
    addDetail(details, 'Account', text(payload, 'accountName') ?? text(payload, 'accountId'));
    addDetail(details, 'Date', text(payload, 'occurredAt') ? formatLocalDate(text(payload, 'occurredAt')!, locale) : null);
    omittedFields.push(...['Amount', 'Description', 'Category', 'Account', 'Date'].filter((field) => !details.some((item) => item.label === field)));
    return { title: 'Expense to review', operationLabel: 'Create expense', details, omittedFields };
  }

  if (proposal.type === 'create_income') {
    addDetail(details, 'Amount', formattedAmount);
    addDetail(details, 'Description', text(payload, 'description'));
    addDetail(details, 'Category', text(payload, 'category'));
    addDetail(details, 'Destination account', text(payload, 'accountName') ?? text(payload, 'accountId'));
    addDetail(details, 'Date', text(payload, 'occurredAt') ? formatLocalDate(text(payload, 'occurredAt')!, locale) : null);
    omittedFields.push(...['Amount', 'Description', 'Category', 'Destination account', 'Date'].filter((field) => !details.some((item) => item.label === field)));
    return { title: 'Income to review', operationLabel: 'Create income', details, omittedFields };
  }

  if (proposal.type === 'create_budget') {
    addDetail(details, 'Budget name/category', text(payload, 'category') ?? text(payload, 'title'));
    addDetail(details, 'Budget amount', formattedAmount);
    addDetail(details, 'Period', text(payload, 'period'));
    addDetail(details, 'Scope', text(payload, 'accountName') ?? text(payload, 'accountId'));
    omittedFields.push(...['Budget name/category', 'Budget amount', 'Period', 'Scope'].filter((field) => !details.some((item) => item.label === field)));
    return { title: 'Budget to review', operationLabel: 'Create budget', details, omittedFields };
  }

  if (proposal.type === 'create_savings_goal') {
    addDetail(details, 'Goal name', text(payload, 'title') ?? text(payload, 'goalTitle'));
    addDetail(details, 'Target amount', formattedAmount);
    addDetail(details, 'Target date', text(payload, 'targetDate') ? formatLocalDate(text(payload, 'targetDate')!, locale) : null);
    omittedFields.push(...['Goal name', 'Target amount', 'Target date'].filter((field) => !details.some((item) => item.label === field)));
    return { title: 'Savings goal to review', operationLabel: 'Create savings goal', details, omittedFields };
  }

  addDetail(details, 'Contribution amount', formattedAmount);
  addDetail(details, 'Destination goal', text(payload, 'goalTitle') ?? text(payload, 'title') ?? text(payload, 'goalId'));
  addDetail(details, 'Source account', text(payload, 'accountName') ?? text(payload, 'accountId'));
  addDetail(details, 'Contribution date', text(payload, 'occurredAt') ? formatLocalDate(text(payload, 'occurredAt')!, locale) : null);
  omittedFields.push(...['Contribution amount', 'Destination goal', 'Source account', 'Contribution date'].filter((field) => !details.some((item) => item.label === field)));
  return { title: 'Savings contribution to review', operationLabel: 'Contribute to savings goal', details, omittedFields };
}
