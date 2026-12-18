import { AvailableToSpendBreakdown, FinancialInsight, PrimaryTab } from '../../types/domain';

export type HomeAction =
  | { key: 'add_income'; label: string; kind: 'quick'; quickMode: 'income' }
  | { key: 'add_expense'; label: string; kind: 'quick'; quickMode: 'expense' }
  | { key: 'review_plan'; label: string; kind: 'tab'; tab: PrimaryTab }
  | { key: 'review_activity'; label: string; kind: 'tab'; tab: PrimaryTab }
  | { key: 'ask_nemo'; label: string; kind: 'tab'; tab: PrimaryTab };

export interface HomePresentationInput {
  availableToSpend: AvailableToSpendBreakdown;
  insights: FinancialInsight[];
  hasTransactions: boolean;
  hasAccounts: boolean;
  hasIncomeSources: boolean;
}

export interface HomePresentation {
  primary: {
    kind: 'current_cash' | 'projected_allowance' | 'unavailable';
    label: string;
    explanation: string;
  };
  attention: FinancialInsight | null;
  actions: HomeAction[];
}

function insightPriority(insight: FinancialInsight): number {
  if (insight.id.startsWith('insight-over-')) return 100;
  if (insight.id === 'insight-negative-available') return 95;
  if (insight.id === 'insight-statement-review') return 85;
  if (insight.id.startsWith('insight-warn-')) return 80;
  if (insight.id === 'insight-missing-data') return 70;
  if (insight.tone === 'negative') return 90;
  if (insight.tone === 'attention') return 75;
  return 0;
}

function selectAttention(insights: FinancialInsight[]): FinancialInsight | null {
  return insights.reduce<FinancialInsight | null>((selected, insight) => {
    if (insightPriority(insight) === 0) return selected;
    if (!selected || insightPriority(insight) > insightPriority(selected)) return insight;
    return selected;
  }, null);
}

function actionForInsight(insight: FinancialInsight | null): HomeAction | null {
  if (insight?.actionTarget === 'Plan') {
    return { key: 'review_plan', label: insight.actionLabel ?? 'Review Plan', kind: 'tab', tab: 'Plan' };
  }
  if (insight?.actionTarget === 'Activity') {
    return {
      key: 'review_activity',
      label: insight.actionLabel ?? 'Review Activity',
      kind: 'tab',
      tab: 'Activity',
    };
  }
  return null;
}

export function selectHomePresentation(input: HomePresentationInput): HomePresentation {
  const { availableToSpend, insights } = input;
  const hasVerifiedCash = availableToSpend.actualVerifiedBalance !== null;
  const primary = hasVerifiedCash
    ? {
        kind: 'current_cash' as const,
        label: 'Current cash position',
        explanation: 'Calculated from recorded cashflow and constrained by your verified account balance.',
      }
    : availableToSpend.sufficiencyStatus === 'insufficient'
      ? {
          kind: 'unavailable' as const,
          label: 'Position unavailable',
          explanation: `Add ${availableToSpend.missingInputs.join(' or ').toLowerCase()} to calculate a safe position.`,
        }
      : {
          kind: 'projected_allowance' as const,
          label: 'Projected Available-to-Spend',
          explanation:
            availableToSpend.unreceivedExpectedIncome > 0
              ? 'Planning estimate including expected income that has not been received.'
              : 'Deterministic planning estimate from recorded income, expenses and commitments.',
        };

  const attention = selectAttention(insights);
  const actions: HomeAction[] = [];
  const insightAction = actionForInsight(attention);

  if (availableToSpend.sufficiencyStatus === 'insufficient') {
    if (!input.hasIncomeSources) {
      actions.push({ key: 'add_income', label: 'Add income', kind: 'quick', quickMode: 'income' });
    }
    actions.push({ key: 'review_plan', label: 'Open Plan', kind: 'tab', tab: 'Plan' });
  } else if (insightAction) {
    actions.push(insightAction);
  } else if (!input.hasTransactions) {
    actions.push({ key: 'add_expense', label: 'Add expense', kind: 'quick', quickMode: 'expense' });
  } else {
    actions.push({ key: 'ask_nemo', label: 'Ask Nemo', kind: 'tab', tab: 'Nemo' });
  }

  return { primary, attention, actions: actions.slice(0, 2) };
}
