import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHomeCompanionAccessibilityLabel,
  getNemoHeroBubbleCopy,
  getNemoStateMotionSpec,
  selectPlanCoachingStrip,
  resolveNemoStateForEvent,
  selectChatNemoState,
  selectDashboardNemoState,
  selectPlanNemoState,
  shouldTriggerGoalCelebration,
} from '../src/services/character/nemoCharacterMotion';
import { WorkspaceCoordinator } from '../src/store/workspaceController';
import type { NemoState } from '../src/types/domain';

test('resolveNemoStateForEvent maps application events accurately without routine celebration', () => {
  assert.equal(resolveNemoStateForEvent('welcome_opened'), 'idle');
  assert.equal(resolveNemoStateForEvent('onboarding_answer_completed'), 'happy');
  assert.equal(resolveNemoStateForEvent('financial_data_saving'), 'thinking');
  assert.equal(resolveNemoStateForEvent('nemo_request_submitted'), 'thinking');
  assert.equal(
    resolveNemoStateForEvent('voice_recording_started', { isRecordingActive: true }),
    'listening',
  );
  assert.equal(
    resolveNemoStateForEvent('voice_recording_started', { isRecordingActive: false }),
    'idle',
  );
  assert.equal(resolveNemoStateForEvent('voice_recording_stopped'), 'idle');
  assert.equal(resolveNemoStateForEvent('goal_milestone_reached'), 'celebrating');
  assert.equal(resolveNemoStateForEvent('financial_warning_detected'), 'concerned');
  assert.equal(resolveNemoStateForEvent('financial_action_succeeded'), 'happy');
  assert.equal(resolveNemoStateForEvent('routine_state_update'), 'idle');
});

test('screen state selectors prioritize active safety, recording, and milestone signals', () => {
  assert.equal(
    selectDashboardNemoState({
      hasOverBudget: true,
      availableToSpend: 5000,
      globalNemoState: 'happy',
    }),
    'concerned',
  );
  assert.equal(
    selectDashboardNemoState({
      hasOverBudget: false,
      availableToSpend: -100,
      globalNemoState: 'idle',
    }),
    'concerned',
  );
  assert.equal(
    selectDashboardNemoState({
      hasOverBudget: false,
      availableToSpend: 5000,
      globalNemoState: 'happy',
    }),
    'happy',
  );

  // Listening only when recording is active
  assert.equal(
    selectChatNemoState({
      isRecordingActive: true,
      isSubmitting: true,
      lastMessageState: 'idle',
    }),
    'listening',
  );
  assert.equal(
    selectChatNemoState({
      isRecordingActive: false,
      isSubmitting: true,
      lastMessageState: 'idle',
    }),
    'thinking',
  );
  assert.equal(
    selectChatNemoState({
      isRecordingActive: false,
      isSubmitting: false,
      lastMessageState: 'happy',
    }),
    'happy',
  );

  // Plan selector
  assert.equal(
    selectPlanNemoState({
      hasGoalMilestoneCelebration: true,
      isSaving: true,
      hasOverBudget: true,
    }),
    'celebrating',
  );
  assert.equal(
    selectPlanNemoState({
      hasGoalMilestoneCelebration: false,
      isSaving: true,
      hasOverBudget: true,
    }),
    'thinking',
  );
  assert.equal(
    selectPlanNemoState({
      hasGoalMilestoneCelebration: false,
      isSaving: false,
      hasOverBudget: true,
    }),
    'concerned',
  );
  assert.equal(
    selectPlanNemoState({
      hasGoalMilestoneCelebration: false,
      isSaving: false,
      hasOverBudget: false,
    }),
    'idle',
  );
});

test('getNemoHeroBubbleCopy maps every NemoState accurately with calm fallback copy', () => {
  assert.equal(getNemoHeroBubbleCopy('idle'), 'Your money. Understood.');
  assert.equal(getNemoHeroBubbleCopy('listening'), 'Listening to your voice note...');
  assert.equal(getNemoHeroBubbleCopy('thinking'), 'Thinking through your financial picture...');
  assert.equal(getNemoHeroBubbleCopy('happy'), 'Everything is up to date. Ready for what is next.');
  assert.equal(
    getNemoHeroBubbleCopy('concerned'),
    'A few items need a closer look. Ask me to walk through them.',
  );
  assert.equal(
    getNemoHeroBubbleCopy('celebrating'),
    'Nice milestone reached. Keep building momentum at your pace.',
  );
});

test('buildHomeCompanionAccessibilityLabel includes contextual message and navigation purpose', () => {
  assert.equal(buildHomeCompanionAccessibilityLabel(), 'Open Nemo companion');
  assert.equal(buildHomeCompanionAccessibilityLabel('   '), 'Open Nemo companion');
  assert.equal(
    buildHomeCompanionAccessibilityLabel('You are within budget this week.'),
    'Nemo: You are within budget this week. Tap to open Nemo.',
  );
});

test('selectPlanCoachingStrip stays hidden when idle and prioritizes over-budget over milestone', () => {
  assert.equal(
    selectPlanCoachingStrip({ celebrationMsg: null, overBudgetCategories: [] }),
    null,
  );
  const milestone = selectPlanCoachingStrip({
    celebrationMsg: 'Emergency Fund reached 50%!',
    overBudgetCategories: [],
  });
  assert.equal(milestone?.state, 'celebrating');
  assert.equal(milestone?.message, 'Emergency Fund reached 50%!');
  assert.equal(milestone?.prompt, undefined);

  const warning = selectPlanCoachingStrip({
    celebrationMsg: 'Emergency Fund reached 50%!',
    overBudgetCategories: ['Food & Dining', 'Shopping'],
  });
  assert.equal(warning?.state, 'concerned');
  assert.ok((warning?.message ?? '').includes('Food & Dining'));
  assert.ok((warning?.prompt ?? '').includes('Food & Dining'));
});

test('getNemoStateMotionSpec configures all 6 states and stops continuous loops under reducedMotion', () => {
  const states: NemoState[] = [
    'idle',
    'happy',
    'thinking',
    'listening',
    'concerned',
    'celebrating',
  ];

  for (const state of states) {
    const normal = getNemoStateMotionSpec(state, false);
    const reduced = getNemoStateMotionSpec(state, true);

    assert.equal(normal.useJarAsset, state === 'celebrating');
    assert.equal(reduced.useJarAsset, state === 'celebrating');

    // Reduced motion must disable all looping & motion amplitudes/durations
    assert.equal(reduced.loopEnabled, false);
    assert.equal(reduced.floatAmplitude, 0);
    assert.equal(reduced.floatDurationMs, 0);
    assert.equal(reduced.scaleAmplitude, 0);
    assert.equal(reduced.scaleDurationMs, 0);
    assert.equal(reduced.tiltDeg, 0);
    assert.equal(reduced.tiltDurationMs, 0);

    // Semantic indicators remain visible
    assert.equal(reduced.showThinkingDots, state === 'thinking');
    assert.equal(reduced.showWaveform, state === 'listening');
    assert.equal(reduced.showConcernedAccent, state === 'concerned');
    assert.equal(reduced.showCelebrationBurst, state === 'celebrating');
  }

  assert.equal(getNemoStateMotionSpec('idle', false).loopEnabled, true);
  assert.equal(getNemoStateMotionSpec('concerned', false).loopEnabled, false);
  assert.ok(getNemoStateMotionSpec('celebrating', false).showCelebrationBurst);
});

test('shouldTriggerGoalCelebration fires only when crossing meaningful milestone thresholds', () => {
  assert.equal(shouldTriggerGoalCelebration(10, 20), false);
  assert.equal(shouldTriggerGoalCelebration(20, 25), true);
  assert.equal(shouldTriggerGoalCelebration(30, 45), false);
  assert.equal(shouldTriggerGoalCelebration(45, 55), true);
  assert.equal(shouldTriggerGoalCelebration(70, 75), true);
  assert.equal(shouldTriggerGoalCelebration(90, 100), true);
  assert.equal(shouldTriggerGoalCelebration(100, 110), false);
  assert.equal(shouldTriggerGoalCelebration(50, 40), false);
});

test('WorkspaceCoordinator resets globalNemoState to idle on sign-out', () => {
  const coordinator = new WorkspaceCoordinator({
    authEpoch: 1,
    isHydrating: false,
    session: { userId: 'u1', email: 'u1@example.com', mode: 'local' },
    workspace: null,
    syncError: null,
    activeTab: 'Home',
    globalNemoState: 'celebrating',
  });

  coordinator.dispatch({ type: 'SET_GLOBAL_NEMO_STATE', state: 'thinking' });
  assert.equal(coordinator.getState().globalNemoState, 'thinking');

  coordinator.dispatch({ type: 'SIGN_OUT' });
  assert.equal(coordinator.getState().globalNemoState, 'idle');
});
