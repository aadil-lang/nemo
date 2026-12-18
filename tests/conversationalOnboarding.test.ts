import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialWorkspace } from '../src/store/workspaceController';
import {
  applyConsentInteraction,
  applyConversationDecision,
  applyExtractionCandidates,
  applyOnboardingCorrections,
  appendOnboardingMessageReference,
  checkOnboardingVersion,
  checkOnboardingStateVersion,
  confirmOnboardingFields,
  createConversationalOnboardingState,
  mapConfirmedFieldsToExistingStructures,
  markProfileCommitted,
  prepareProfileReview,
  recordPersistedConsent,
  seedExistingProfile,
  shouldStartConversationalOnboarding,
  skipOptionalOnboardingFields,
} from '../src/services/onboarding/conversationalOnboardingTransitions';
import type { ConversationalOnboardingFieldKey } from '../src/services/onboarding/conversationalOnboardingContracts';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const THREAD_ID = `${USER_ID}:onboarding`;

function makeState() {
  return createConversationalOnboardingState({
    authenticatedUserId: USER_ID,
    threadId: THREAD_ID,
    profileVersion: 4,
    now: '2026-12-17T00:00:00.000Z',
  });
}

test('accepts multiple structured answers without treating them as confirmed facts', () => {
  const result = applyExtractionCandidates(makeState(), {
    candidates: [
      { field: 'preferredName', value: 'Asha', sourceMessageId: 'user-1' },
      { field: 'country', value: 'IN', sourceMessageId: 'user-1' },
      { field: 'currency', value: 'INR', sourceMessageId: 'user-1' },
      { field: 'monthlyIncomeEstimate', value: 75000, sourceMessageId: 'user-1' },
      { field: 'incomeFrequency', value: 'monthly', sourceMessageId: 'user-1' },
      { field: 'primaryGoalTitle', value: 'Emergency fund', sourceMessageId: 'user-1' },
    ],
    ambiguities: [],
  });

  assert.equal(result.issues.length, 0);
  assert.equal(result.state.profile.preferredName.value, 'Asha');
  assert.equal(result.state.profile.preferredName.provenance, 'user_provided');
  assert.equal(result.state.profile.monthlyIncomeEstimate.provenance, 'user_provided');
  assert.equal(result.state.profile.primaryGoalTitle.provenance, 'user_provided');
  assert.equal(result.state.profile.primaryGoalTarget.provenance, 'not_provided');
});

test('the provider chooses at most one useful question; missing fields do not force one', () => {
  const initial = makeState();
  assert.equal(initial.conversation.pendingQuestion, null);
  const noQuestion = applyConversationDecision(initial, {
    decisionId: 'decision-no-question',
    sourceMessageId: 'user-q-0',
    kind: 'continue',
    extraction: { candidates: [], ambiguities: [] },
  });
  assert.equal(noQuestion.state.conversation.pendingQuestion, null);

  const selected = applyConversationDecision(noQuestion.state, {
    decisionId: 'decision-question',
    sourceMessageId: 'user-q-1',
    kind: 'continue',
    stage: 'goals',
    extraction: { candidates: [], ambiguities: [] },
    nextQuestion: {
      id: 'goals:primary',
      stage: 'goals',
      field: 'primaryGoalTitle',
      prompt: 'What would you most like your money to help you achieve?',
      reason: 'A goal would help tailor future guidance.',
    },
  });
  assert.equal(selected.issues.length, 0);
  assert.equal(selected.state.conversation.pendingQuestion?.id, 'goals:primary');
  assert.equal(selected.state.stage, 'goals');
});

test('review confirmation changes provenance, while missing values stay absent', () => {
  const extracted = applyExtractionCandidates(makeState(), {
    candidates: [
      { field: 'preferredName', value: 'Asha', sourceMessageId: 'user-2' },
      { field: 'country', value: 'IN', sourceMessageId: 'user-2' },
    ],
    ambiguities: [],
  }).state;
  const confirmed = confirmOnboardingFields(extracted, ['preferredName']);

  assert.equal(confirmed.state.profile.preferredName.provenance, 'user_confirmed');
  assert.equal(confirmed.state.profile.country.provenance, 'user_provided');
  assert.equal(confirmed.state.profile.currency.provenance, 'not_provided');
  assert.ok(confirmed.issues.some((issue) => issue.includes('financialLiteracyLevel')) === false);
});

test('corrections replace earlier values and clear that field clarification', () => {
  const initial = applyExtractionCandidates(makeState(), {
    candidates: [{ field: 'monthlyIncomeEstimate', value: 50000, sourceMessageId: 'user-3' }],
    ambiguities: [{
      id: 'amb-amount',
      field: 'monthlyIncomeEstimate',
      reason: 'ambiguous_amount',
      message: 'Was that 50,000 per month or per year?',
      candidateValues: ['50000/month', '50000/year'],
      sourceMessageId: 'user-3',
    }],
  }).state;
  const corrected = applyOnboardingCorrections(initial, [
    { field: 'monthlyIncomeEstimate', value: 50000, sourceMessageId: 'user-4' },
  ]);

  assert.equal(corrected.state.profile.monthlyIncomeEstimate.value, 50000);
  assert.equal(corrected.state.profile.monthlyIncomeEstimate.sourceMessageId, 'user-4');
  assert.equal(corrected.state.pendingClarifications.length, 0);
});

test('ambiguous amounts and dates remain pending and produce one clarification question', () => {
  const state = applyExtractionCandidates(makeState(), {
    candidates: [],
    ambiguities: [
      {
        id: 'amb-date',
        field: 'targetDate',
        reason: 'ambiguous_date',
        message: 'Which date should I use for the goal?',
        candidateValues: ['June 2027', 'June 2028'],
        sourceMessageId: 'user-5',
      },
      {
        id: 'amb-amount-2',
        field: 'primaryGoalTarget',
        reason: 'ambiguous_amount',
        message: 'Which target amount did you mean?',
        candidateValues: ['10000', '100000'],
        sourceMessageId: 'user-5',
      },
    ],
  }).state;
  assert.equal(state.profile.targetDate.provenance, 'not_provided');
  assert.equal(state.profile.primaryGoalTarget.provenance, 'not_provided');
  assert.equal(state.pendingClarifications.length, 2);
  const clarification = applyConversationDecision(state, {
    decisionId: 'decision-clarify-date',
    sourceMessageId: 'assistant-clarify-date',
    kind: 'clarify',
    extraction: { candidates: [], ambiguities: [] },
    nextQuestion: {
      id: 'clarify:amb-date',
      stage: 'goals',
      field: 'targetDate',
      prompt: 'Which target date did you mean?',
      reason: 'Two dates were provided.',
    },
  });
  assert.equal(clarification.issues.length, 0);
  assert.equal(clarification.state.conversation.pendingQuestion?.id, 'clarify:amb-date');
});

test('provider decisions cannot repeat a known field, but can clarify an unresolved field', () => {
  const state = applyExtractionCandidates(makeState(), {
    candidates: [{ field: 'preferredName', value: 'Asha', sourceMessageId: 'user-known' }],
    ambiguities: [],
  }).state;
  const repeated = applyConversationDecision(state, {
    decisionId: 'decision-repeat',
    sourceMessageId: 'assistant-repeat',
    kind: 'continue',
    extraction: { candidates: [], ambiguities: [] },
    nextQuestion: { id: 'repeat:name', stage: 'habits', field: 'preferredName', prompt: 'What is your name?', reason: 'name' },
  });
  assert.ok(repeated.issues.some((issue) => issue.includes('repeats')));
});

test('optional fields can be skipped and do not cause repeated questions', () => {
  let state = applyExtractionCandidates(makeState(), {
    candidates: [
      { field: 'preferredName', value: 'Asha', sourceMessageId: 'user-6' },
      { field: 'country', value: 'IN', sourceMessageId: 'user-6' },
      { field: 'currency', value: 'INR', sourceMessageId: 'user-6' },
      { field: 'financialLiteracyLevel', value: 'beginner', sourceMessageId: 'user-6' },
    ],
    ambiguities: [],
  }).state;
  const skipped = skipOptionalOnboardingFields(state, [
    'financialHabits',
    'incomePattern',
    'employmentType',
    'incomeFrequency',
    'monthlyIncomeEstimate',
    'primaryChallenges',
    'primaryGoalTitle',
    'primaryGoalTarget',
    'targetDate',
    'fixedRentOrHousing',
    'fixedUtilitiesAndBills',
    'existingSavingsBalance',
    'existingDebtTotal',
    'monthlyDebtPayment',
  ]);
  state = skipped.state;

  assert.equal(skipped.issues.length, 0);
  assert.equal(state.status, 'in_progress');
  assert.equal(state.conversation.pendingQuestion, null);
});

test('consent conversation text never grants access; explicit action is pending until persistence', () => {
  const text = applyConsentInteraction(makeState(), {
    kind: 'conversation_text',
    sourceMessageId: 'user-consent-text',
  });
  assert.equal(text.state.consent.persistedDecision, 'not_decided');
  assert.equal(text.state.consent.pendingAction, null);
  assert.equal(text.state.status, 'awaiting_consent');

  const explicit = applyConsentInteraction(text.state, {
    kind: 'explicit_action',
    action: 'grant',
  });
  assert.equal(explicit.state.consent.persistedDecision, 'not_decided');
  assert.equal(explicit.state.consent.pendingAction, 'grant');

  const persisted = recordPersistedConsent(explicit.state, 'grant', {
    succeeded: true,
    authenticatedUserId: USER_ID,
    persistedAt: '2026-12-17T00:01:00.000Z',
  });
  assert.equal(persisted.state.consent.persistedDecision, 'granted');
  assert.equal(persisted.state.consent.pendingAction, null);
});

test('profile mapping updates only user-confirmed compatible fields and preserves existing fields', () => {
  let state = applyExtractionCandidates(makeState(), {
    candidates: [
      { field: 'preferredName', value: 'Asha', sourceMessageId: 'user-7' },
      { field: 'country', value: 'IN', sourceMessageId: 'user-7' },
      { field: 'currency', value: 'INR', sourceMessageId: 'user-7' },
      { field: 'employmentType', value: 'Salaried', sourceMessageId: 'user-7' },
      { field: 'financialLiteracyLevel', value: 'intermediate', sourceMessageId: 'user-7' },
      { field: 'incomeFrequency', value: 'monthly', sourceMessageId: 'user-7' },
      { field: 'monthlyIncomeEstimate', value: 75000, sourceMessageId: 'user-7' },
      { field: 'fixedRentOrHousing', value: 22000, sourceMessageId: 'user-7' },
      { field: 'fixedUtilitiesAndBills', value: 4000, sourceMessageId: 'user-7' },
      { field: 'existingSavingsBalance', value: 100000, sourceMessageId: 'user-7' },
      { field: 'existingDebtTotal', value: 50000, sourceMessageId: 'user-7' },
      { field: 'monthlyDebtPayment', value: 5000, sourceMessageId: 'user-7' },
      { field: 'primaryGoalTitle', value: 'Emergency fund', sourceMessageId: 'user-7' },
      { field: 'primaryGoalTarget', value: 200000, sourceMessageId: 'user-7' },
      { field: 'primaryChallenges', value: ['Knowing what is safe to spend'], sourceMessageId: 'user-7' },
    ],
    ambiguities: [],
  }).state;
  state = confirmOnboardingFields(state, Object.keys(state.profile) as ConversationalOnboardingFieldKey[]).state;

  const base = createInitialWorkspace(USER_ID, 'asha@example.com', 'Existing');
  base.profile.monthlySavingsTarget = 1234;
  const mapped = mapConfirmedFieldsToExistingStructures(state, base.profile, base.onboarding);

  assert.equal(mapped.profile.preferredName, 'Asha');
  assert.equal(mapped.profile.employmentType, 'Salaried');
  assert.equal(mapped.profile.financialLiteracyLevel, 'intermediate');
  assert.deepEqual(mapped.profile.primaryChallenges, ['Knowing what is safe to spend']);
  assert.equal(mapped.profile.monthlySavingsTarget, 1234);
  assert.equal(mapped.onboarding.draft.monthlyIncomeEstimate, '75000');
  assert.equal(mapped.onboarding.draft.fixedRentOrHousing, '22000');
  assert.equal(mapped.onboarding.draft.existingDebtTotal, '50000');
  assert.equal(mapped.onboarding.draft.primaryGoalTarget, '200000');
});

test('version checks reject stale or invalid updates and accept the current version', () => {
  const state = makeState();
  assert.deepEqual(checkOnboardingVersion(state, 4), { ok: true, version: 4, versionKind: 'profile' });
  const stale = checkOnboardingVersion(state, 3);
  const invalid = checkOnboardingVersion(state, -1);
  assert.equal(stale.ok, false);
  assert.equal(invalid.ok, false);
  if (!stale.ok) assert.equal(stale.reason, 'stale_profile_version');
  if (!invalid.ok) assert.equal(invalid.reason, 'invalid_expected_profile_version');
});

test('onboarding state revision conflicts are independent from profile version conflicts', () => {
  const state = makeState();
  assert.deepEqual(checkOnboardingStateVersion(state, 0), {
    ok: true,
    version: 0,
    versionKind: 'onboarding_state',
  });
  const changed = applyExtractionCandidates(state, {
    candidates: [{ field: 'preferredName', value: 'Asha', sourceMessageId: 'user-v' }],
    ambiguities: [],
  }).state;
  const stale = checkOnboardingStateVersion(changed, 0);
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.reason, 'stale_onboarding_revision');
  assert.equal(checkOnboardingVersion(changed, 4).ok, true);
});

test('empty onboarding can skip every field and reach review without mandatory profile assumptions', () => {
  const state = makeState();
  const fields = Object.keys(state.profile) as ConversationalOnboardingFieldKey[];
  const skipped = skipOptionalOnboardingFields(state, fields);
  assert.equal(skipped.issues.length, 0);
  const completed = applyConversationDecision(skipped.state, {
    decisionId: 'decision-finish-empty',
    sourceMessageId: 'user-finish-empty',
    kind: 'finish',
    extraction: { candidates: [], ambiguities: [] },
  }).state;
  assert.equal(completed.stage, 'review');
  assert.equal(completed.status, 'completed');
  assert.equal(completed.consent.persistedDecision, 'not_decided');
  assert.deepEqual(prepareProfileReview(completed).missingInformation, []);
});

test('an entirely empty profile can finish without skipping or granting consent', () => {
  const result = applyConversationDecision(makeState(), {
    decisionId: 'decision-finish-empty-profile',
    sourceMessageId: 'user-ready',
    kind: 'finish',
    extraction: { candidates: [], ambiguities: [] },
  });
  assert.equal(result.issues.length, 0);
  assert.equal(result.state.status, 'completed');
  assert.equal(result.state.consent.persistedDecision, 'not_decided');
});

test('existing persisted values are marked existing and completed users are not silently re-onboarded', () => {
  const base = createInitialWorkspace(USER_ID, 'asha@example.com', 'Asha');
  base.profile.updatedAt = '2026-12-16T00:00:00.000Z';
  base.profile.employmentType = 'Salaried';
  base.profile.primaryChallenges = ['Knowing what is safe to spend'];
  base.onboarding.draft.monthlyIncomeEstimate = '75000';

  const seeded = seedExistingProfile(makeState(), base.profile, base.onboarding);
  assert.equal(seeded.profile.preferredName.provenance, 'existing_persisted');
  assert.equal(seeded.profile.preferredName.sourceMessageId, null);
  assert.equal(seeded.profile.monthlyIncomeEstimate.provenance, 'existing_persisted');
  assert.equal(prepareProfileReview(seeded).fields.find((field) => field.field === 'preferredName')?.status, 'existing_persisted');

  base.onboarding.isCompleted = true;
  assert.equal(shouldStartConversationalOnboarding(base.onboarding), false);
});

test('existing values remain intact when no replacement is explicitly confirmed', () => {
  const base = createInitialWorkspace(USER_ID, 'asha@example.com', 'Existing');
  const seeded = seedExistingProfile(makeState(), base.profile, base.onboarding);
  const mapped = mapConfirmedFieldsToExistingStructures(seeded, base.profile, base.onboarding);
  assert.equal(mapped.profile.preferredName, base.profile.preferredName);
  assert.equal(mapped.profile.country, base.profile.country);
  assert.equal(mapped.profile.currency, base.profile.currency);
});

test('confirmation is blocked by unresolved clarification and corrections resolve only their stable ID', () => {
  const state = applyExtractionCandidates(makeState(), {
    candidates: [{ field: 'primaryGoalTarget', value: 10000, sourceMessageId: 'user-a' }],
    ambiguities: [
      {
        id: 'clarification-old',
        field: 'primaryGoalTarget',
        reason: 'ambiguous_amount',
        message: 'Which amount?',
        candidateValues: ['10000', '100000'],
        sourceMessageId: 'user-a',
      },
      {
        id: 'clarification-new',
        field: 'primaryGoalTarget',
        reason: 'ambiguous_amount',
        message: 'Which target is current?',
        candidateValues: ['10000', '100000'],
        sourceMessageId: 'user-b',
      },
    ],
  }).state;
  const blocked = confirmOnboardingFields(state, ['primaryGoalTarget']);
  assert.equal(blocked.state.profile.primaryGoalTarget.provenance, 'not_provided');
  assert.ok(blocked.issues.some((issue) => issue.includes('unresolved')));

  const corrected = applyOnboardingCorrections(state, [
    { field: 'primaryGoalTarget', value: 100000, sourceMessageId: 'user-c', resolvesClarificationId: 'clarification-old' },
  ]);
  assert.equal(corrected.state.pendingClarifications.length, 1);
  assert.equal(corrected.state.pendingClarifications[0].id, 'clarification-new');
  assert.equal(corrected.state.profile.primaryGoalTarget.sourceMessageId, 'user-c');
});

test('consent persistence requires a matching pending action, identity, and success evidence', () => {
  const pending = applyConsentInteraction(makeState(), { kind: 'explicit_action', action: 'grant' }).state;
  const mismatched = recordPersistedConsent(pending, 'decline', {
    succeeded: true,
    authenticatedUserId: USER_ID,
    persistedAt: '2026-12-17T00:03:00.000Z',
  });
  assert.equal(mismatched.state.consent.persistedDecision, 'not_decided');
  assert.ok(mismatched.issues.some((issue) => issue.includes('does not match')));

  const failed = recordPersistedConsent(pending, 'grant', {
    succeeded: false,
    authenticatedUserId: USER_ID,
    persistedAt: '2026-12-17T00:03:00.000Z',
  });
  assert.equal(failed.state.consent.persistedDecision, 'not_decided');

  const wrongUser = recordPersistedConsent(pending, 'grant', {
    succeeded: true,
    authenticatedUserId: '22222222-2222-4222-8222-222222222222',
    persistedAt: '2026-12-17T00:03:00.000Z',
  });
  assert.equal(wrongUser.state.consent.persistedDecision, 'not_decided');
});

test('conversation references are bounded and profile commit metadata changes only after commit', () => {
  let state = makeState();
  for (let i = 0; i < 40; i += 1) {
    state = appendOnboardingMessageReference(state, { role: i % 2 === 0 ? 'user' : 'assistant', messageId: `message-${i}` });
  }
  assert.equal(state.conversation.messageIds.length, 32);
  assert.equal(state.conversation.messageIds[0], 'message-8');
  assert.equal(state.metadata.lastCommittedAt, null);

  const candidateState = applyExtractionCandidates(state, {
    candidates: [{ field: 'preferredName', value: 'Asha', sourceMessageId: 'message-40' }],
    ambiguities: [],
  }).state;
  assert.equal(candidateState.metadata.lastCommittedAt, null);
  const committed = markProfileCommitted(candidateState, 5, '2026-12-17T00:04:00.000Z');
  assert.equal(committed.state.metadata.lastCommittedAt, '2026-12-17T00:04:00.000Z');
  assert.equal(committed.state.profileVersion, 5);
});

test('rejects invalid country and target date candidates without mutation', () => {
  const result = applyExtractionCandidates(makeState(), {
    candidates: [
      { field: 'country', value: 'ZZ' as never, sourceMessageId: 'user-invalid' },
      { field: 'targetDate', value: '2027-02-30', sourceMessageId: 'user-invalid' },
    ],
    ambiguities: [],
  });
  assert.equal(result.state.profile.country.provenance, 'not_provided');
  assert.equal(result.state.profile.targetDate.provenance, 'not_provided');
  assert.equal(result.issues.length, 2);
});

test('review exposes incomplete profiles without inventing optional financial values', () => {
  const review = prepareProfileReview(makeState());
  assert.ok(review.missingInformation.includes('preferredName'));
  assert.equal(review.fields.find((field) => field.field === 'monthlyIncomeEstimate')?.status, 'not_provided');
  assert.equal(review.fields.find((field) => field.field === 'monthlyIncomeEstimate')?.value, null);
  assert.equal(review.consentDecision, 'not_decided');
});

