import {
  OnboardingState,
  UserProfile,
} from '../../types/domain';
import { COUNTRIES } from '../globalisation/locale';
import {
  ConversationalOnboardingFieldKey,
  ConversationalOnboardingProfileFields,
  ConversationalOnboardingState,
  CONVERSATIONAL_ONBOARDING_STATE_VERSION,
  CONVERSATIONAL_ONBOARDING_FIELD_KEYS,
  ConversationDecision,
  OnboardingConsentInteraction,
  ConsentPersistenceEvidence,
  OnboardingCorrection,
  OnboardingCorrectionRequest,
  OnboardingDraftMapping,
  OnboardingExtractionResult,
  OnboardingField,
  OnboardingReview,
  OnboardingReviewField,
  OnboardingTransitionResult,
  OnboardingVersionCheck,
  OptionalOnboardingFieldKey,
  MAX_ONBOARDING_MESSAGE_REFERENCES,
} from './conversationalOnboardingContracts';

const NOT_PROVIDED = <T>(): OnboardingField<T> => ({
  status: 'not_provided',
  value: null,
  provenance: 'not_provided',
  sourceMessageId: null,
  capturedAt: null,
});

function nowIso(): string {
  return new Date().toISOString();
}

function makeField<K extends ConversationalOnboardingFieldKey>(
  candidate: { field: K; value: ConversationalOnboardingProfileFields[K]; sourceMessageId: string },
  status: 'provided' | 'confirmed',
): OnboardingField<ConversationalOnboardingProfileFields[K]> {
  return {
    status,
    value: candidate.value,
    provenance: status === 'confirmed' ? 'user_confirmed' : 'user_provided',
    sourceMessageId: candidate.sourceMessageId,
    capturedAt: nowIso(),
  };
}

function makeExistingField<K extends ConversationalOnboardingFieldKey>(
  value: ConversationalOnboardingProfileFields[K],
  capturedAt: string,
): OnboardingField<ConversationalOnboardingProfileFields[K]> {
  return {
    status: 'existing',
    value,
    provenance: 'existing_persisted',
    sourceMessageId: null,
    capturedAt,
  };
}

function cloneState(state: ConversationalOnboardingState): ConversationalOnboardingState {
  return {
    ...state,
    profile: { ...state.profile },
    missingInformation: [...state.missingInformation],
    pendingClarifications: state.pendingClarifications.map((item) => ({
      ...item,
      candidateValues: [...item.candidateValues],
    })),
    skippedFields: [...state.skippedFields],
    consent: { ...state.consent },
    conversation: {
      ...state.conversation,
      messageIds: [...state.conversation.messageIds],
      pendingQuestion: state.conversation.pendingQuestion
        ? { ...state.conversation.pendingQuestion }
        : null,
    },
    metadata: { ...state.metadata },
    onboardingRevision: state.onboardingRevision + 1,
  };
}

function isPopulated(field: OnboardingField<unknown>): boolean {
  return field.status !== 'not_provided';
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function isValidCandidate(candidate: OnboardingCorrection): boolean {
  if (candidate.sourceMessageId.trim() === '') return false;
  if (candidate.field === 'country') return Object.prototype.hasOwnProperty.call(COUNTRIES, candidate.value);
  if (candidate.field === 'targetDate') return isValidDate(candidate.value);
  if (candidate.field === 'incomeFrequency') return ['monthly', 'biweekly', 'weekly', 'quarterly', 'annual', 'irregular'].includes(candidate.value);
  if (candidate.field === 'financialLiteracyLevel') return ['beginner', 'intermediate', 'confident'].includes(candidate.value);
  if (typeof candidate.value === 'number') return Number.isFinite(candidate.value) && candidate.value >= 0;
  if (typeof candidate.value === 'string') return candidate.value.trim().length > 0;
  if (Array.isArray(candidate.value)) return candidate.value.every((item) => typeof item === 'string');
  return true;
}

export function createConversationalOnboardingState(input: {
  authenticatedUserId: string;
  threadId: string;
  profileVersion?: number;
  consentVersion?: string;
  now?: string;
}): ConversationalOnboardingState {
  const now = input.now ?? nowIso();
  const profile = Object.fromEntries(
    CONVERSATIONAL_ONBOARDING_FIELD_KEYS.map((field) => [field, NOT_PROVIDED()]),
  ) as ConversationalOnboardingState['profile'];

  return {
    authenticatedUserId: input.authenticatedUserId,
    threadId: input.threadId,
    stateVersion: CONVERSATIONAL_ONBOARDING_STATE_VERSION,
    status: 'not_started',
    stage: 'welcome',
    profile,
    missingInformation: [...CONVERSATIONAL_ONBOARDING_FIELD_KEYS],
    pendingClarifications: [],
    skippedFields: [],
    consent: {
      persistedDecision: 'not_decided',
      pendingAction: null,
      persistedAt: null,
      consentVersion: input.consentVersion ?? '1.0',
    },
    conversation: {
      messageIds: [],
      lastUserMessageId: null,
      lastAssistantMessageId: null,
      lastDecisionId: null,
      pendingQuestion: null,
      lastSummary: null,
    },
    profileVersion: input.profileVersion ?? 0,
    onboardingRevision: 0,
    metadata: { createdAt: now, updatedAt: now, lastCommittedAt: null },
  };
}

export function seedExistingProfile(
  state: ConversationalOnboardingState,
  profile: UserProfile,
  onboarding: OnboardingState,
): ConversationalOnboardingState {
  const next = cloneState(state);
  const capturedAt = profile.updatedAt || profile.createdAt;
  const setExisting = <K extends ConversationalOnboardingFieldKey>(
    field: K,
    value: ConversationalOnboardingProfileFields[K] | null,
  ) => {
    if (value === null) return;
    next.profile[field] = makeExistingField(value, capturedAt) as never;
    next.skippedFields = next.skippedFields.filter((skipped) => skipped !== field);
  };

  setExisting('preferredName', profile.preferredName || null);
  setExisting('country', profile.country);
  setExisting('currency', profile.currency);
  setExisting('employmentType', profile.employmentType || null);
  setExisting('financialLiteracyLevel', profile.financialLiteracyLevel);
  setExisting('primaryChallenges', profile.primaryChallenges.length > 0 ? [...profile.primaryChallenges] : null);
  const draft = onboarding.draft;
  setExisting('incomePattern', draft.employmentType || null);
  setExisting('incomeFrequency', draft.incomeFrequency || null);
  setExisting('monthlyIncomeEstimate', draft.monthlyIncomeEstimate.trim() ? Number(draft.monthlyIncomeEstimate) : null);
  setExisting('fixedRentOrHousing', draft.fixedRentOrHousing.trim() ? Number(draft.fixedRentOrHousing) : null);
  setExisting('fixedUtilitiesAndBills', draft.fixedUtilitiesAndBills.trim() ? Number(draft.fixedUtilitiesAndBills) : null);
  setExisting('existingSavingsBalance', draft.existingSavingsBalance.trim() ? Number(draft.existingSavingsBalance) : null);
  setExisting('existingDebtTotal', profile.existingDebtTotal || (draft.existingDebtTotal.trim() ? Number(draft.existingDebtTotal) : null));
  setExisting('monthlyDebtPayment', profile.monthlyDebtPayment || (draft.monthlyDebtPayment.trim() ? Number(draft.monthlyDebtPayment) : null));
  setExisting('primaryGoalTitle', draft.primaryGoalTitle.trim() || null);
  setExisting('primaryGoalTarget', draft.primaryGoalTarget.trim() ? Number(draft.primaryGoalTarget) : null);
  setExisting('targetDate', null);
  setExisting('financialHabits', null);

  next.missingInformation = detectMissingInformation(next);
  next.status = onboarding.isCompleted ? 'completed' : 'review';
  next.stage = 'review';
  next.metadata.lastCommittedAt = profile.updatedAt || null;
  return next;
}

export function applyExtractionCandidates(
  state: ConversationalOnboardingState,
  extraction: OnboardingExtractionResult,
): OnboardingTransitionResult {
  const next = cloneState(state);
  const issues: string[] = [];
  const ambiguityFields = new Set(extraction.ambiguities.map((item) => item.field));

  for (const candidate of extraction.candidates) {
    if (!isValidCandidate(candidate)) {
      issues.push(`Rejected invalid candidate for ${candidate.field}.`);
      continue;
    }
    if (ambiguityFields.has(candidate.field)) continue;
    next.profile[candidate.field] = makeField(candidate, 'provided') as never;
    next.skippedFields = next.skippedFields.filter((field) => field !== candidate.field);
  }

  next.pendingClarifications = [
    ...next.pendingClarifications.filter(
      (existing) => !extraction.ambiguities.some((item) => item.id === existing.id),
    ),
    ...extraction.ambiguities.map((item) => ({ ...item, candidateValues: [...item.candidateValues] })),
  ];
  next.missingInformation = detectMissingInformation(next);
  next.status = next.consent.persistedDecision === 'not_decided' ? 'in_progress' : 'review';
  next.conversation.pendingQuestion = null;
  next.metadata.updatedAt = nowIso();
  return { state: next, issues };
}

export function confirmOnboardingFields(
  state: ConversationalOnboardingState,
  fields: ConversationalOnboardingFieldKey[],
): OnboardingTransitionResult {
  const next = cloneState(state);
  const issues: string[] = [];
  for (const field of fields) {
    const current = next.profile[field];
    if (next.pendingClarifications.some((item) => item.field === field)) {
      issues.push(`Cannot confirm ${field} while its clarification is unresolved.`);
      continue;
    }
    if (current.status === 'not_provided') {
      issues.push(`Cannot confirm ${field} because it was not provided.`);
      continue;
    }
    next.profile[field] = { ...current, status: 'confirmed', provenance: 'user_confirmed' } as never;
  }
  next.missingInformation = detectMissingInformation(next);
  next.metadata.updatedAt = nowIso();
  return { state: next, issues };
}

export function applyOnboardingCorrections(
  state: ConversationalOnboardingState,
  corrections: OnboardingCorrectionRequest[],
): OnboardingTransitionResult {
  const applied = applyExtractionCandidates(state, {
    candidates: corrections,
    ambiguities: [],
  });
  const next = applied.state;
  next.pendingClarifications = next.pendingClarifications.filter((item) => {
    const correction = corrections.find((candidate) => candidate.field === item.field);
    if (!correction) return true;
    if (correction.resolvesClarificationId) return correction.resolvesClarificationId !== item.id;
    // Backward-compatible shorthand is safe only when the field has one
    // unresolved clarification; multiple clarifications require a stable ID.
    const sameFieldCount = next.pendingClarifications.filter((candidate) => candidate.field === item.field).length;
    return sameFieldCount !== 1;
  });
  next.status = 'review';
  return { state: next, issues: applied.issues };
}

export function skipOptionalOnboardingFields(
  state: ConversationalOnboardingState,
  fields: OptionalOnboardingFieldKey[],
): OnboardingTransitionResult {
  const next = cloneState(state);
  const issues: string[] = [];
  for (const field of fields) {
    next.profile[field] = NOT_PROVIDED() as never;
    if (!next.skippedFields.includes(field)) next.skippedFields.push(field);
    next.pendingClarifications = next.pendingClarifications.filter((item) => item.field !== field);
  }
  next.missingInformation = detectMissingInformation(next);
  next.metadata.updatedAt = nowIso();
  return { state: next, issues };
}

export function detectMissingInformation(
  state: ConversationalOnboardingState,
): ConversationalOnboardingFieldKey[] {
  return CONVERSATIONAL_ONBOARDING_FIELD_KEYS.filter(
    (field) => !isPopulated(state.profile[field]) && !state.skippedFields.includes(field),
  );
}

export function detectAmbiguousInformation(
  state: ConversationalOnboardingState,
): ConversationalOnboardingState['pendingClarifications'] {
  return state.pendingClarifications.map((item) => ({ ...item, candidateValues: [...item.candidateValues] }));
}

function questionRepeatsKnownInformation(
  state: ConversationalOnboardingState,
  decision: ConversationDecision,
): boolean {
  const question = decision.nextQuestion;
  if (!question?.field) return false;
  return isPopulated(state.profile[question.field]) &&
    !state.pendingClarifications.some((item) => item.field === question.field);
}

/**
 * Applies a provider's structured conversational decision. The future model
 * adapter chooses intent, topic, summary, and whether a follow-up is useful;
 * this layer validates provenance, ambiguity, repetition, and completion.
 */
export function applyConversationDecision(
  state: ConversationalOnboardingState,
  decision: ConversationDecision,
): OnboardingTransitionResult {
  if (!decision.decisionId.trim() || !decision.sourceMessageId.trim()) {
    return { state, issues: ['Conversation decisions require stable decision and source message IDs.'] };
  }
  if (decision.nextQuestion && (!decision.nextQuestion.id.trim() || !decision.nextQuestion.prompt.trim())) {
    return { state, issues: ['A proposed onboarding question requires a stable ID and prompt.'] };
  }
  if (state.conversation.lastDecisionId === decision.decisionId) {
    return { state, issues: [] };
  }
  if (questionRepeatsKnownInformation(state, decision)) {
    return { state, issues: ['The proposed question repeats information already supplied or confirmed.'] };
  }

  const applied = applyExtractionCandidates(state, decision.extraction);
  const next = applied.state;
  const issues = [...applied.issues];
  next.conversation.lastDecisionId = decision.decisionId;
  next.conversation.pendingQuestion = decision.nextQuestion
    ? { ...decision.nextQuestion }
    : null;
  next.conversation.lastSummary = decision.summary ?? null;
  if (decision.stage) next.stage = decision.stage;

  if (decision.kind === 'finish') {
    if (next.pendingClarifications.length > 0) {
      return { state, issues: [...issues, 'Onboarding cannot finish while a clarification remains unresolved.'] };
    }
    next.status = 'completed';
    next.stage = 'review';
  } else if (decision.kind === 'clarify') {
    next.status = 'in_progress';
  } else if (decision.kind === 'summarize' || decision.kind === 'change_topic') {
    next.status = 'review';
  }
  next.metadata.updatedAt = nowIso();
  return { state: next, issues };
}

export function applyConsentInteraction(
  state: ConversationalOnboardingState,
  interaction: OnboardingConsentInteraction,
): OnboardingTransitionResult {
  const next = cloneState(state);
  if (interaction.kind === 'conversation_text') {
    next.status = 'awaiting_consent';
    next.stage = 'consent';
    next.consent.pendingAction = null;
    next.metadata.updatedAt = nowIso();
    return { state: next, issues: ['Conversation text does not grant financial-context consent.'] };
  }

  next.status = 'awaiting_consent';
  next.stage = 'consent';
  next.consent.pendingAction = interaction.action;
  next.metadata.updatedAt = nowIso();
  return { state: next, issues: [] };
}

export function recordPersistedConsent(
  state: ConversationalOnboardingState,
  action: 'grant' | 'decline' | 'withdraw',
  evidence: ConsentPersistenceEvidence,
): OnboardingTransitionResult {
  const next = cloneState(state);
  if (!evidence.succeeded) {
    return { state, issues: ['Consent persistence did not succeed; persisted decision is unchanged.'] };
  }
  if (evidence.authenticatedUserId !== state.authenticatedUserId) {
    return { state, issues: ['Consent persistence identity does not match the authenticated onboarding user.'] };
  }
  if (state.consent.pendingAction !== action) {
    return { state, issues: [`Consent action ${action} does not match the pending explicit action.`] };
  }
  next.consent.persistedDecision = action === 'grant' ? 'granted' : action === 'decline' ? 'declined' : 'withdrawn';
  next.consent.pendingAction = null;
  next.consent.persistedAt = evidence.persistedAt;
  next.status = 'review';
  next.stage = 'review';
  next.metadata.updatedAt = evidence.persistedAt;
  return { state: next, issues: [] };
}

export function prepareProfileReview(state: ConversationalOnboardingState): OnboardingReview {
  const fields: OnboardingReviewField[] = (Object.keys(state.profile) as ConversationalOnboardingFieldKey[]).map((field) => {
    const current = state.profile[field];
    return {
      field,
      value: current.value,
      status: current.provenance,
      sourceMessageId: current.sourceMessageId,
    };
  });
  return {
    fields,
    missingInformation: detectMissingInformation(state),
    pendingClarifications: detectAmbiguousInformation(state),
    consentDecision: state.consent.persistedDecision,
  };
}

export function checkOnboardingVersion(
  state: ConversationalOnboardingState,
  expectedProfileVersion: number,
): OnboardingVersionCheck {
  if (!Number.isInteger(expectedProfileVersion) || expectedProfileVersion < 0) {
    return { ok: false, reason: 'invalid_expected_profile_version', expectedVersion: expectedProfileVersion, actualVersion: state.profileVersion, versionKind: 'profile' };
  }
  if (expectedProfileVersion !== state.profileVersion) {
    return { ok: false, reason: 'stale_profile_version', expectedVersion: expectedProfileVersion, actualVersion: state.profileVersion, versionKind: 'profile' };
  }
  return { ok: true, version: state.profileVersion, versionKind: 'profile' };
}

export function checkOnboardingStateVersion(
  state: ConversationalOnboardingState,
  expectedRevision: number,
): OnboardingVersionCheck {
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) {
    return { ok: false, reason: 'invalid_expected_onboarding_revision', expectedVersion: expectedRevision, actualVersion: state.onboardingRevision, versionKind: 'onboarding_state' };
  }
  if (expectedRevision !== state.onboardingRevision) {
    return { ok: false, reason: 'stale_onboarding_revision', expectedVersion: expectedRevision, actualVersion: state.onboardingRevision, versionKind: 'onboarding_state' };
  }
  return { ok: true, version: state.onboardingRevision, versionKind: 'onboarding_state' };
}

export function markProfileCommitted(
  state: ConversationalOnboardingState,
  profileVersion: number,
  committedAt: string,
): OnboardingTransitionResult {
  if (!Number.isInteger(profileVersion) || profileVersion < 0) {
    return { state, issues: ['Committed profile version is invalid.'] };
  }
  const next = cloneState(state);
  next.profileVersion = profileVersion;
  next.metadata.lastCommittedAt = committedAt;
  next.metadata.updatedAt = committedAt;
  return { state: next, issues: [] };
}

export function appendOnboardingMessageReference(
  state: ConversationalOnboardingState,
  input: { role: 'user' | 'assistant'; messageId: string },
): ConversationalOnboardingState {
  if (!input.messageId.trim()) return state;
  const next = cloneState(state);
  next.conversation.messageIds = [
    ...next.conversation.messageIds.filter((id) => id !== input.messageId),
    input.messageId,
  ].slice(-MAX_ONBOARDING_MESSAGE_REFERENCES);
  if (input.role === 'user') next.conversation.lastUserMessageId = input.messageId;
  else next.conversation.lastAssistantMessageId = input.messageId;
  return next;
}

export function shouldStartConversationalOnboarding(onboarding: OnboardingState): boolean {
  return !onboarding.isCompleted;
}

function confirmedValue<K extends ConversationalOnboardingFieldKey>(
  state: ConversationalOnboardingState,
  field: K,
): ConversationalOnboardingProfileFields[K] | null {
  const current = state.profile[field];
  return current.status === 'confirmed' ? current.value : null;
}

export function mapConfirmedFieldsToExistingStructures(
  state: ConversationalOnboardingState,
  baseProfile: UserProfile,
  baseOnboarding: OnboardingState,
): OnboardingDraftMapping {
  const profile = { ...baseProfile };
  const draft = { ...baseOnboarding.draft };
  const preferredName = confirmedValue(state, 'preferredName');
  const country = confirmedValue(state, 'country');
  const currency = confirmedValue(state, 'currency');
  const employmentType = confirmedValue(state, 'employmentType');
  const literacy = confirmedValue(state, 'financialLiteracyLevel');
  const challenges = confirmedValue(state, 'primaryChallenges');
  const income = confirmedValue(state, 'monthlyIncomeEstimate');
  const frequency = confirmedValue(state, 'incomeFrequency');
  const rent = confirmedValue(state, 'fixedRentOrHousing');
  const utilities = confirmedValue(state, 'fixedUtilitiesAndBills');
  const savings = confirmedValue(state, 'existingSavingsBalance');
  const debt = confirmedValue(state, 'existingDebtTotal');
  const debtPayment = confirmedValue(state, 'monthlyDebtPayment');
  const goal = confirmedValue(state, 'primaryGoalTitle');
  const goalTarget = confirmedValue(state, 'primaryGoalTarget');

  if (preferredName !== null) { profile.preferredName = preferredName; draft.preferredName = preferredName; }
  if (country !== null) {
    profile.country = country;
    profile.locale = COUNTRIES[country].defaultLocale;
    draft.country = country;
  }
  if (currency !== null) { profile.currency = currency; draft.currency = currency; }
  if (employmentType !== null) { profile.employmentType = employmentType; draft.employmentType = employmentType; }
  if (literacy !== null) { profile.financialLiteracyLevel = literacy; draft.literacyLevel = literacy; }
  if (challenges !== null) { profile.primaryChallenges = [...challenges]; draft.challenges = [...challenges]; }
  if (income !== null) draft.monthlyIncomeEstimate = String(income);
  if (frequency !== null) draft.incomeFrequency = frequency;
  if (rent !== null) draft.fixedRentOrHousing = String(rent);
  if (utilities !== null) draft.fixedUtilitiesAndBills = String(utilities);
  if (savings !== null) draft.existingSavingsBalance = String(savings);
  if (debt !== null) draft.existingDebtTotal = String(debt);
  if (debtPayment !== null) draft.monthlyDebtPayment = String(debtPayment);
  if (goal !== null) draft.primaryGoalTitle = goal;
  if (goalTarget !== null) draft.primaryGoalTarget = String(goalTarget);

  return {
    // The caller must persist successfully before commit metadata changes.
    profile,
    onboarding: { ...baseOnboarding, draft },
  };
}

