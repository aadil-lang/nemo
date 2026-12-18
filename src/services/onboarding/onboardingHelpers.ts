import {
  ConsentRecord,
  OnboardingState,
  OnboardingStepKey,
} from '../../types/domain';
import { COUNTRIES, getFrequencyLabel } from '../globalisation/locale';

export const ONBOARDING_STEP_ORDER: OnboardingStepKey[] = [
  'welcome',
  'financial_context_consent',
  'personal_details',
  'employment_income',
  'regular_expenses',
  'savings_debts',
  'goals_challenges',
  'statement_upload',
  'profile_review',
];

export interface OnboardingStepMeta {
  title: string;
  nemoPrompt: string;
  nemoFollowUp: string;
  whyWeAsk: string;
  optional: boolean;
}

export const ONBOARDING_STEP_META: Record<OnboardingStepKey, OnboardingStepMeta> = {
  welcome: {
    title: 'Welcome to Nemo',
    nemoPrompt:
      "Hi! I'm Nemo, your calm financial companion. We'll set up your space together in short steps — and you can skip anything optional.",
    nemoFollowUp:
      'First, please review how your financial data is handled so you stay in full control.',
    whyWeAsk:
      'Before storing or analysing your numbers, Nemo asks for your explicit permission so you stay in full control of your financial data.',
    optional: false,
  },
  financial_context_consent: {
    title: 'Nemo financial intelligence',
    nemoPrompt: 'Would you like Nemo to understand your financial context?',
    nemoFollowUp:
      'You can enable this now or continue without it and decide later in Profile.',
    whyWeAsk:
      'Nemo only reads your authenticated financial records after you explicitly allow it. This permission is separate from approving any financial action.',
    optional: true,
  },
  personal_details: {
    title: 'Personal details',
    nemoPrompt:
      'What should I call you, where are you based, and how comfortable do you feel with money planning right now?',
    nemoFollowUp:
      'This lets me format your currency properly and adjust how simply or detailed I explain things.',
    whyWeAsk:
      'Your country and currency tune number formatting, tax/UPI categories, and how plainly Nemo explains concepts.',
    optional: false,
  },
  employment_income: {
    title: 'Employment & income',
    nemoPrompt: 'Roughly how much comes in, and how often are you paid?',
    nemoFollowUp:
      'An estimate is totally fine — this stays clearly marked as projected income until real deposits arrive.',
    whyWeAsk:
      'Your recurring income anchors projected spending allowance while keeping verified cash separate.',
    optional: true,
  },
  regular_expenses: {
    title: 'Regular expenses',
    nemoPrompt: 'What are your steady monthly bills like rent, housing, and utilities?',
    nemoFollowUp:
      'Setting aside predictable bills early keeps your day-to-day allowance calm and realistic.',
    whyWeAsk:
      'Setting aside predictable bills early keeps your day-to-day spending estimate realistic and calm.',
    optional: true,
  },
  savings_debts: {
    title: 'Savings & debts',
    nemoPrompt: 'Do you have an existing savings cushion or monthly loan/EMI payments?',
    nemoFollowUp:
      'Sharing this helps me balance debt comfort with realistic savings milestones.',
    whyWeAsk:
      'Debt repayments reduce true disposable cashflow, while existing savings help calibrate realistic goals.',
    optional: true,
  },
  goals_challenges: {
    title: 'Financial goals & challenges',
    nemoPrompt: 'What would make money feel calmer over the next few months?',
    nemoFollowUp:
      'Pick a savings goal and any challenges you want me to keep in mind.',
    whyWeAsk:
      'Knowing your top goal and stress points lets Nemo prioritise relevant nudges instead of noisy alerts.',
    optional: true,
  },
  statement_upload: {
    title: 'Optional bank statement',
    nemoPrompt:
      'Want a head start? You can upload a PDF bank statement — you will review every row before anything saves.',
    nemoFollowUp:
      'Or skip this step for now and add transactions whenever you are ready.',
    whyWeAsk:
      'Importing past transactions avoids manual entry while keeping every extracted item marked as unverified until you approve it.',
    optional: true,
  },
  profile_review: {
    title: 'Financial profile review',
    nemoPrompt:
      "Here's everything we captured together. Tap any answer card to edit, or head into your dashboard.",
    nemoFollowUp:
      'You can always update these details later from Plan or Profile.',
    whyWeAsk:
      'Reviewing your inputs confirms that your dashboard starts with transparent, user-verified assumptions.',
    optional: false,
  },
};

export interface OnboardingProgressInfo {
  stepIndex: number;
  totalSteps: number;
  progressFraction: number;
  stepLabel: string;
}

export function getOnboardingProgress(currentStep: OnboardingStepKey): OnboardingProgressInfo {
  const stepIndex = Math.max(0, ONBOARDING_STEP_ORDER.indexOf(currentStep));
  const totalSteps = ONBOARDING_STEP_ORDER.length;
  return {
    stepIndex,
    totalSteps,
    progressFraction: (stepIndex + 1) / totalSteps,
    stepLabel: `STEP ${stepIndex + 1} OF ${totalSteps}`,
  };
}

export function getNextOnboardingStep(currentStep: OnboardingStepKey): OnboardingStepKey {
  const idx = Math.max(0, ONBOARDING_STEP_ORDER.indexOf(currentStep));
  return ONBOARDING_STEP_ORDER[Math.min(ONBOARDING_STEP_ORDER.length - 1, idx + 1)];
}

export function getPrevOnboardingStep(currentStep: OnboardingStepKey): OnboardingStepKey {
  const idx = Math.max(0, ONBOARDING_STEP_ORDER.indexOf(currentStep));
  return ONBOARDING_STEP_ORDER[Math.max(0, idx - 1)];
}

export interface OnboardingReviewItem {
  key: string;
  label: string;
  value: string;
  step: OnboardingStepKey;
  isSkipped: boolean;
}

export function buildOnboardingReviewItems(
  draft: OnboardingState['draft'],
): OnboardingReviewItem[] {
  const countryName = COUNTRIES[draft.country].name;
  const freqLabel = getFrequencyLabel(draft.incomeFrequency, draft.country);

  const hasIncome = Boolean(draft.monthlyIncomeEstimate.trim());
  const hasBills = Boolean(
    draft.fixedRentOrHousing.trim() || draft.fixedUtilitiesAndBills.trim(),
  );
  const hasSavingsOrDebt = Boolean(
    draft.existingSavingsBalance.trim() ||
      draft.existingDebtTotal.trim() ||
      draft.monthlyDebtPayment.trim(),
  );
  const hasGoal = Boolean(draft.primaryGoalTitle.trim());

  return [
    {
      key: 'personal',
      label: 'Personal',
      value: `${draft.preferredName.trim() || 'Friend'} · ${countryName} (${draft.currency})`,
      step: 'personal_details',
      isSkipped: false,
    },
    {
      key: 'income',
      label: 'Income',
      value: hasIncome
        ? `${draft.monthlyIncomeEstimate.trim()} ${draft.currency} (${freqLabel})`
        : 'Skipped for now',
      step: 'employment_income',
      isSkipped: !hasIncome,
    },
    {
      key: 'bills',
      label: 'Regular bills',
      value: hasBills
        ? `Housing ${draft.fixedRentOrHousing.trim() || '0'} · Utilities ${draft.fixedUtilitiesAndBills.trim() || '0'} ${draft.currency}`
        : 'Skipped for now',
      step: 'regular_expenses',
      isSkipped: !hasBills,
    },
    {
      key: 'savings_debt',
      label: 'Savings & Debt',
      value: hasSavingsOrDebt
        ? `Balance ${draft.existingSavingsBalance.trim() || '0'} · Monthly debt ${draft.monthlyDebtPayment.trim() || '0'} ${draft.currency}`
        : 'Skipped for now',
      step: 'savings_debts',
      isSkipped: !hasSavingsOrDebt,
    },
    {
      key: 'goal',
      label: 'Primary Goal',
      value: hasGoal
        ? `${draft.primaryGoalTitle.trim()} (${draft.primaryGoalTarget.trim() || '0'} ${draft.currency})`
        : 'None set yet',
      step: 'goals_challenges',
      isSkipped: !hasGoal,
    },
  ];
}

export function hasRequiredOnboardingConsent(consent: ConsentRecord): boolean {
  return Boolean(consent.financialDataProcessing);
}
