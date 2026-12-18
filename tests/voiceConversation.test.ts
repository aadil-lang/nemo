import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canStartRecording,
  canSubmitTranscript,
  formatRecordingDuration,
  INITIAL_VOICE_FLOW_STATE,
  mapVoicePhaseToNemoState,
  MAX_AUTO_SPEAK_CHARS,
  MAX_RECORDING_DURATION_MS,
  MAX_TRANSCRIPTION_BYTES,
  MIN_RECORDING_DURATION_MS,
  shouldAutoSpeakResponse,
  validateRecordedAudio,
  VoiceFlowState,
} from '../src/services/voice/voiceHelpers';
import { orchestrateNemoReply } from '../src/services/ai/nemoOrchestrator';
import {
  executeConfirmProposal,
  WorkspaceDeps,
} from '../src/store/workspaceActions';
import {
  UserWorkspaceData,
  WorkspaceCoordinator,
} from '../src/store/workspaceController';

const TEST_USER_ID = '00000000-0000-4000-8000-000000000001';

function makeLocalWorkspace(): UserWorkspaceData {
  const now = '2026-12-16T10:00:00.000Z';
  return {
    profile: {
      id: TEST_USER_ID,
      email: 'asha@example.com',
      fullName: 'Asha Rao',
      preferredName: 'Asha',
      country: 'IN',
      currency: 'INR',
      locale: 'en-IN',
      financialPeriodStartDay: 1,
      employmentType: 'Salaried',
      financialLiteracyLevel: 'beginner',
      primaryChallenges: [],
      monthlySavingsTarget: 5000,
      existingDebtTotal: 0,
      monthlyDebtPayment: 0,
      themePreference: 'light',
      reducedMotionOverride: false,
      notifications: {
        budgetWarnings: true,
        billReminders: true,
        goalMilestones: true,
        weeklyCalmSummary: true,
      },
      consent: {
        financialDataProcessing: true,
        aiContextRetrieval: true,
        statementParsing: true,
        consentedAt: now,
        consentVersion: '1.0',
      },
      createdAt: now,
      updatedAt: now,
    },
    onboarding: {
      currentStep: 'profile_review',
      completedSteps: ['welcome', 'personal_details'],
      skippedSteps: [],
      isCompleted: true,
      allowDashboardWithIncomplete: false,
      lastSavedAt: now,
      draft: {
        preferredName: 'Asha',
        country: 'IN',
        currency: 'INR',
        employmentType: 'Salaried',
        monthlyIncomeEstimate: '65000',
        incomeFrequency: 'monthly',
        fixedRentOrHousing: '18000',
        fixedUtilitiesAndBills: '3000',
        existingSavingsBalance: '25000',
        existingDebtTotal: '0',
        monthlyDebtPayment: '0',
        primaryGoalTitle: 'Emergency Fund',
        primaryGoalTarget: '100000',
        challenges: [],
        literacyLevel: 'beginner',
      },
    },
    accounts: [
      {
        id: 'acc-1',
        userId: TEST_USER_ID,
        name: 'HDFC Savings',
        institution: 'HDFC',
        accountType: 'checking',
        currency: 'INR',
        actualBalance: 25000,
        provenance: 'user_entered',
        lastReconciledAt: now,
      },
    ],
    incomeSources: [
      {
        id: 'inc-1',
        userId: TEST_USER_ID,
        name: 'Salary',
        amount: 65000,
        currency: 'INR',
        frequency: 'monthly',
        category: 'Salary',
        isActive: true,
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      },
    ],
    transactions: [],
    budgets: [],
    savingsGoals: [],
    statementJobs: [],
    chatMessages: [],
  };
}

test('validateRecordedAudio enforces non-empty, duration bounds, and file size limits', () => {
  assert.equal(
    validateRecordedAudio({ uri: null, durationMs: 2000 }).ok,
    false,
  );
  assert.equal(
    validateRecordedAudio({ uri: 'file:///voice.m4a', durationMs: MIN_RECORDING_DURATION_MS - 100 }).ok,
    false,
  );
  assert.equal(
    validateRecordedAudio({ uri: 'file:///voice.m4a', durationMs: MAX_RECORDING_DURATION_MS + 1000 }).ok,
    false,
  );
  assert.equal(
    validateRecordedAudio({ uri: 'file:///voice.m4a', durationMs: 2500, sizeBytes: 0 }).ok,
    false,
  );
  assert.equal(
    validateRecordedAudio({
      uri: 'file:///voice.m4a',
      durationMs: 2500,
      sizeBytes: MAX_TRANSCRIPTION_BYTES + 1,
    }).ok,
    false,
  );
  assert.equal(
    validateRecordedAudio({
      uri: 'file:///voice.m4a',
      durationMs: 3200,
      sizeBytes: 48_000,
    }).ok,
    true,
  );
});

test('voice phase transitions, character state mapping, and duplicate submission guards', () => {
  assert.equal(canStartRecording('idle'), true);
  assert.equal(canStartRecording('error'), true);
  assert.equal(canStartRecording('recording'), false);
  assert.equal(canStartRecording('transcribing'), false);
  assert.equal(canStartRecording('reviewing'), false);

  assert.equal(mapVoicePhaseToNemoState('recording', false), 'listening');
  assert.equal(mapVoicePhaseToNemoState('transcribing', false), 'thinking');
  assert.equal(mapVoicePhaseToNemoState('reviewing', false), 'idle');
  assert.equal(mapVoicePhaseToNemoState('reviewing', true), 'thinking');
  assert.equal(mapVoicePhaseToNemoState('error', false), 'concerned');

  // Transcript review & duplicate submission guard
  const emptyReview: VoiceFlowState = {
    ...INITIAL_VOICE_FLOW_STATE,
    phase: 'reviewing',
    transcriptDraft: '   ',
  };
  assert.equal(canSubmitTranscript(emptyReview), false);

  const validReview: VoiceFlowState = {
    ...INITIAL_VOICE_FLOW_STATE,
    phase: 'reviewing',
    transcriptDraft: 'Add ₹450 expense for groceries',
  };
  assert.equal(canSubmitTranscript(validReview), true);

  // Duplicate submit prevented once isSubmittingConfirmed = true
  assert.equal(
    canSubmitTranscript({ ...validReview, isSubmittingConfirmed: true }),
    false,
  );
  assert.equal(formatRecordingDuration(65_000), '1:05');
});

test('shouldAutoSpeakResponse respects voice toggle, length cap, and sensitive proposal gate', () => {
  assert.equal(shouldAutoSpeakResponse('Your budget is on track.', false), false);
  assert.equal(shouldAutoSpeakResponse('Your budget is on track.', true), true);
  assert.equal(
    shouldAutoSpeakResponse('Please confirm saving ₹450.', true, { isSensitive: true }),
    false,
  );
  assert.equal(
    shouldAutoSpeakResponse('a'.repeat(MAX_AUTO_SPEAK_CHARS + 1), true),
    false,
  );
});

test('confirmed voice transcript enters Nemo conversation and requires explicit confirmation before saving', async () => {
  const ws = makeLocalWorkspace();
  const coordinator = new WorkspaceCoordinator({
    authEpoch: 1,
    isHydrating: false,
    session: { userId: TEST_USER_ID, email: 'asha@example.com', mode: 'local' },
    workspace: ws,
    syncError: null,
    activeTab: 'Nemo',
    globalNemoState: 'idle',
  });
  const deps: WorkspaceDeps = {
    getSupabase: () => null,
    saveLocalWorkspace: async () => {},
  };

  // User edits transcript and confirms sending to Nemo
  const reply = await orchestrateNemoReply({
    userPrompt: 'Add 450 expense for groceries',
    snapshot: {
      profile: ws.profile,
      accounts: ws.accounts,
      incomeSources: ws.incomeSources,
      transactions: ws.transactions,
      budgets: ws.budgets,
      savingsGoals: ws.savingsGoals,
    },
    history: [],
  });

  assert.equal(ws.transactions.length, 0); // Must NOT auto-save before explicit confirmation
  assert.ok(reply.proposal);
  assert.equal(reply.proposal?.status, 'pending_confirmation');
  assert.equal(reply.proposal?.type, 'create_expense');

  const nemoMsgId = 'msg-nemo-1';
  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch: 1,
    userId: TEST_USER_ID,
    updater: (prev) => ({
      ...prev,
      chatMessages: [
        ...prev.chatMessages,
        {
          id: nemoMsgId,
          userId: TEST_USER_ID,
          role: 'nemo',
          content: reply.replyText,
          nemoState: reply.nemoState,
          proposal: reply.proposal,
          createdAt: '2026-12-16T10:01:00.000Z',
        },
      ],
    }),
  });

  // Explicit user confirmation persists the expense
  await executeConfirmProposal(coordinator, deps, nemoMsgId, reply.proposal!);
  const afterConfirm = coordinator.getState().workspace!;
  assert.equal(afterConfirm.transactions.length, 1);
  assert.equal(afterConfirm.transactions[0].amount, 450);
  assert.equal(
    afterConfirm.chatMessages.find((m) => m.id === nemoMsgId)?.proposal?.status,
    'confirmed',
  );
});
