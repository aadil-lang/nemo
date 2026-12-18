import {
  CountryCode,
  CurrencyCode,
  IncomeFrequency,
  OnboardingState,
  UserProfile,
} from '../../types/domain';

export const CONVERSATIONAL_ONBOARDING_STATE_VERSION = '2026-12-17.d2.v1';
/** Keep only the latest bounded message IDs needed to resume the workflow. */
export const MAX_ONBOARDING_MESSAGE_REFERENCES = 32;

export type ConversationalOnboardingStage =
  | 'welcome'
  | 'habits'
  | 'income'
  | 'priorities'
  | 'goals'
  | 'consent'
  | 'review';

export type ConversationalOnboardingStatus =
  | 'not_started'
  | 'in_progress'
  | 'awaiting_consent'
  | 'review'
  | 'completed';

export type OnboardingFieldProvenance =
  | 'existing_persisted'
  | 'user_provided'
  | 'user_confirmed'
  | 'not_provided';

export type OnboardingField<T> =
  | {
      status: 'existing' | 'provided' | 'confirmed';
      value: T;
      provenance: Extract<OnboardingFieldProvenance, 'existing_persisted' | 'user_provided' | 'user_confirmed'>;
      sourceMessageId: string | null;
      capturedAt: string;
    }
  | {
      status: 'not_provided';
      value: null;
      provenance: 'not_provided';
      sourceMessageId: null;
      capturedAt: null;
    };

export interface OnboardingClarification {
  id: string;
  field: ConversationalOnboardingFieldKey;
  reason: 'ambiguous_amount' | 'ambiguous_date' | 'ambiguous_value' | 'invalid_value';
  message: string;
  candidateValues: string[];
  sourceMessageId: string;
}

export interface ConversationalOnboardingProfileFields {
  preferredName: string;
  country: CountryCode;
  currency: CurrencyCode;
  employmentType: string;
  financialLiteracyLevel: UserProfile['financialLiteracyLevel'];
  incomePattern: string;
  incomeFrequency: IncomeFrequency;
  monthlyIncomeEstimate: number;
  fixedRentOrHousing: number;
  fixedUtilitiesAndBills: number;
  existingSavingsBalance: number;
  existingDebtTotal: number;
  monthlyDebtPayment: number;
  primaryGoalTitle: string;
  primaryGoalTarget: number;
  targetDate: string;
  primaryChallenges: string[];
  financialHabits: string[];
}

export type ConversationalOnboardingFieldKey = keyof ConversationalOnboardingProfileFields;
export type OnboardingFieldMap = {
  [K in ConversationalOnboardingFieldKey]: OnboardingField<ConversationalOnboardingProfileFields[K]>;
};

/**
 * Typed field inventory for storage, review, and compatibility mapping only.
 * This is deliberately not a required-field list and must never drive questions
 * or completion.
 */
export const CONVERSATIONAL_ONBOARDING_FIELD_KEYS = [
  'preferredName',
  'country',
  'currency',
  'employmentType',
  'financialLiteracyLevel',
  'incomePattern',
  'incomeFrequency',
  'monthlyIncomeEstimate',
  'fixedRentOrHousing',
  'fixedUtilitiesAndBills',
  'existingSavingsBalance',
  'existingDebtTotal',
  'monthlyDebtPayment',
  'primaryGoalTitle',
  'primaryGoalTarget',
  'targetDate',
  'primaryChallenges',
  'financialHabits',
] as const satisfies readonly ConversationalOnboardingFieldKey[];

export interface OnboardingConsentState {
  /** Persisted authoritative state, not a conversational claim. */
  persistedDecision: 'not_decided' | 'granted' | 'declined' | 'withdrawn';
  /** An explicit UI action awaiting authenticated persistence. */
  pendingAction: 'grant' | 'decline' | 'withdraw' | null;
  persistedAt: string | null;
  consentVersion: string;
}

export interface ConversationalOnboardingState {
  authenticatedUserId: string;
  threadId: string;
  stateVersion: string;
  status: ConversationalOnboardingStatus;
  stage: ConversationalOnboardingStage;
  profile: OnboardingFieldMap;
  /** Observational only; never used to force a stage, question, or completion. */
  missingInformation: ConversationalOnboardingFieldKey[];
  pendingClarifications: OnboardingClarification[];
  skippedFields: ConversationalOnboardingFieldKey[];
  consent: OnboardingConsentState;
  conversation: {
    messageIds: string[];
    lastUserMessageId: string | null;
    lastAssistantMessageId: string | null;
    lastDecisionId: string | null;
    pendingQuestion: OnboardingQuestion | null;
    lastSummary: string | null;
  };
  profileVersion: number;
  /** Optimistic version for this conversational onboarding state, independent of profileVersion. */
  onboardingRevision: number;
  metadata: {
    createdAt: string;
    updatedAt: string;
    lastCommittedAt: string | null;
  };
}

export type CandidateValue<K extends ConversationalOnboardingFieldKey> = {
  field: K;
  value: ConversationalOnboardingProfileFields[K];
  sourceMessageId: string;
};

export type OnboardingExtractionCandidate = {
  [K in ConversationalOnboardingFieldKey]: CandidateValue<K>;
}[ConversationalOnboardingFieldKey];

export interface OnboardingExtractionResult {
  candidates: OnboardingExtractionCandidate[];
  ambiguities: OnboardingClarification[];
}

export type OnboardingCorrection = OnboardingExtractionCandidate;

export type OptionalOnboardingFieldKey = ConversationalOnboardingFieldKey;

export type OnboardingCorrectionRequest = OnboardingExtractionCandidate & {
  resolvesClarificationId?: string;
};

export type OnboardingConsentInteraction =
  | { kind: 'conversation_text'; sourceMessageId: string }
  | { kind: 'explicit_action'; action: 'grant' | 'decline' | 'withdraw' };

export type OnboardingAction =
  | 'turn'
  | 'skip_field'
  | 'confirm_extracted_fields'
  | 'correct_field'
  | 'grant_context_consent'
  | 'decline_context_consent'
  | 'complete_review';

export interface OnboardingExtractedField {
  field: ConversationalOnboardingFieldKey;
  value: unknown;
  provenance: 'user_provided' | 'user_confirmed';
  sourceMessageId: string;
}

export interface OnboardingReviewField {
  field: ConversationalOnboardingFieldKey;
  value: unknown;
  status: OnboardingFieldProvenance;
  sourceMessageId: string | null;
}

export interface ConsentPersistenceEvidence {
  succeeded: boolean;
  authenticatedUserId: string;
  persistedAt: string;
}

export interface OnboardingReview {
  fields: OnboardingReviewField[];
  missingInformation: ConversationalOnboardingFieldKey[];
  pendingClarifications: OnboardingClarification[];
  consentDecision: OnboardingConsentState['persistedDecision'];
}

export interface OnboardingVersionConflict {
  ok: false;
  reason:
    | 'stale_profile_version'
    | 'invalid_expected_profile_version'
    | 'stale_onboarding_revision'
    | 'invalid_expected_onboarding_revision';
  expectedVersion: number;
  actualVersion: number;
  versionKind: 'profile' | 'onboarding_state';
}

export interface OnboardingVersionOk {
  ok: true;
  version: number;
  versionKind: 'profile' | 'onboarding_state';
}

export type OnboardingVersionCheck = OnboardingVersionConflict | OnboardingVersionOk;

export interface OnboardingTransitionResult {
  state: ConversationalOnboardingState;
  issues: string[];
}

export type ConversationDecisionKind =
  | 'continue'
  | 'clarify'
  | 'summarize'
  | 'change_topic'
  | 'finish';

/** Provider-independent output from a future model/orchestration adapter. */
export interface ConversationDecision {
  decisionId: string;
  sourceMessageId: string;
  kind: ConversationDecisionKind;
  stage?: ConversationalOnboardingStage;
  extraction: OnboardingExtractionResult;
  nextQuestion?: OnboardingQuestion;
  summary?: string;
}

export interface OnboardingQuestion {
  id: string;
  stage: ConversationalOnboardingStage;
  field: ConversationalOnboardingFieldKey | null;
  prompt: string;
  reason: string;
}

export interface OnboardingDraftMapping {
  profile: UserProfile;
  onboarding: OnboardingState;
}
