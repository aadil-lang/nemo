import { NemoState } from '../../types/domain';

export type NemoCharacterEvent =
  | 'welcome_opened'
  | 'onboarding_answer_completed'
  | 'financial_data_saving'
  | 'nemo_request_submitted'
  | 'voice_recording_started'
  | 'voice_recording_stopped'
  | 'goal_milestone_reached'
  | 'financial_warning_detected'
  | 'financial_action_succeeded'
  | 'routine_state_update';

export interface NemoStateMotionSpec {
  state: NemoState;
  badge: string;
  useJarAsset: boolean;
  loopEnabled: boolean;
  floatAmplitude: number;
  floatDurationMs: number;
  scaleAmplitude: number;
  scaleDurationMs: number;
  tiltDeg: number;
  tiltDurationMs: number;
  showHalo: boolean;
  showSparkles: boolean;
  showThinkingDots: boolean;
  showWaveform: boolean;
  showConcernedAccent: boolean;
  showCelebrationBurst: boolean;
}

const STATE_BADGES: Record<NemoState, string> = {
  idle: 'Calm & ready',
  happy: 'Happy',
  thinking: 'Thinking...',
  listening: 'Listening...',
  concerned: 'Needs attention',
  celebrating: 'Milestone reached',
};

export function resolveNemoStateForEvent(
  event: NemoCharacterEvent,
  options: { isRecordingActive?: boolean; hasMilestone?: boolean } = {},
): NemoState {
  switch (event) {
    case 'welcome_opened':
    case 'voice_recording_stopped':
    case 'routine_state_update':
      return 'idle';
    case 'onboarding_answer_completed':
    case 'financial_action_succeeded':
      return 'happy';
    case 'financial_data_saving':
    case 'nemo_request_submitted':
      return 'thinking';
    case 'voice_recording_started':
      return options.isRecordingActive ? 'listening' : 'idle';
    case 'goal_milestone_reached':
      return options.hasMilestone === false ? 'happy' : 'celebrating';
    case 'financial_warning_detected':
      return 'concerned';
    default:
      return 'idle';
  }
}

export function selectDashboardNemoState(input: {
  hasOverBudget: boolean;
  availableToSpend: number;
  globalNemoState: NemoState;
}): NemoState {
  if (input.hasOverBudget || input.availableToSpend < 0) {
    return 'concerned';
  }
  return input.globalNemoState;
}

export function selectChatNemoState(input: {
  isRecordingActive: boolean;
  isSubmitting: boolean;
  lastMessageState?: NemoState;
}): NemoState {
  if (input.isRecordingActive) return 'listening';
  if (input.isSubmitting) return 'thinking';
  return input.lastMessageState ?? 'idle';
}

export function selectPlanNemoState(input: {
  hasGoalMilestoneCelebration: boolean;
  isSaving?: boolean;
  hasOverBudget?: boolean;
}): NemoState {
  if (input.hasGoalMilestoneCelebration) return 'celebrating';
  if (input.isSaving) return 'thinking';
  if (input.hasOverBudget) return 'concerned';
  return 'idle';
}

const CELEBRATION_MILESTONES = [25, 50, 75, 100];

export function shouldTriggerGoalCelebration(
  previousPct: number,
  nextPct: number,
): boolean {
  if (!Number.isFinite(previousPct) || !Number.isFinite(nextPct)) return false;
  if (nextPct <= previousPct) return false;
  return CELEBRATION_MILESTONES.some(
    (threshold) => previousPct < threshold && nextPct >= threshold,
  );
}

export function getNemoStateMotionSpec(
  state: NemoState,
  reducedMotion: boolean,
): NemoStateMotionSpec {
  const base: Omit<
    NemoStateMotionSpec,
    | 'loopEnabled'
    | 'floatAmplitude'
    | 'floatDurationMs'
    | 'scaleAmplitude'
    | 'scaleDurationMs'
    | 'tiltDeg'
    | 'tiltDurationMs'
  > = {
    state,
    badge: STATE_BADGES[state],
    useJarAsset: state === 'celebrating',
    showHalo: state === 'idle' || state === 'thinking' || state === 'listening' || state === 'happy',
    showSparkles: state === 'happy' || state === 'celebrating',
    showThinkingDots: state === 'thinking',
    showWaveform: state === 'listening',
    showConcernedAccent: state === 'concerned',
    showCelebrationBurst: state === 'celebrating',
  };

  if (reducedMotion) {
    return {
      ...base,
      loopEnabled: false,
      floatAmplitude: 0,
      floatDurationMs: 0,
      scaleAmplitude: 0,
      scaleDurationMs: 0,
      tiltDeg: 0,
      tiltDurationMs: 0,
    };
  }

  switch (state) {
    case 'idle':
      return {
        ...base,
        loopEnabled: true,
        floatAmplitude: 4,
        floatDurationMs: 1800,
        scaleAmplitude: 0.025,
        scaleDurationMs: 1800,
        tiltDeg: 0,
        tiltDurationMs: 0,
      };
    case 'happy':
      return {
        ...base,
        loopEnabled: true,
        floatAmplitude: 7,
        floatDurationMs: 950,
        scaleAmplitude: 0.045,
        scaleDurationMs: 950,
        tiltDeg: 2,
        tiltDurationMs: 950,
      };
    case 'thinking':
      return {
        ...base,
        loopEnabled: true,
        floatAmplitude: 2,
        floatDurationMs: 1100,
        scaleAmplitude: 0.015,
        scaleDurationMs: 1100,
        tiltDeg: 4.5,
        tiltDurationMs: 900,
      };
    case 'listening':
      return {
        ...base,
        loopEnabled: true,
        floatAmplitude: 2,
        floatDurationMs: 850,
        scaleAmplitude: 0.04,
        scaleDurationMs: 850,
        tiltDeg: 0,
        tiltDurationMs: 0,
      };
    case 'concerned':
      return {
        ...base,
        loopEnabled: false,
        floatAmplitude: 0,
        floatDurationMs: 0,
        scaleAmplitude: 0,
        scaleDurationMs: 0,
        tiltDeg: -3.5,
        tiltDurationMs: 320,
      };
    case 'celebrating':
      return {
        ...base,
        loopEnabled: true,
        floatAmplitude: 6,
        floatDurationMs: 700,
        scaleAmplitude: 0.065,
        scaleDurationMs: 700,
        tiltDeg: 3,
        tiltDurationMs: 700,
      };
    default:
      return {
        ...base,
        loopEnabled: false,
        floatAmplitude: 0,
        floatDurationMs: 0,
        scaleAmplitude: 0,
        scaleDurationMs: 0,
        tiltDeg: 0,
        tiltDurationMs: 0,
      };
  }
}

export function getNemoHeroBubbleCopy(state: NemoState): string {
  switch (state) {
    case 'listening':
      return 'Listening to your voice note...';
    case 'thinking':
      return 'Thinking through your financial picture...';
    case 'happy':
      return 'Everything is up to date. Ready for what is next.';
    case 'concerned':
      return 'A few items need a closer look. Ask me to walk through them.';
    case 'celebrating':
      return 'Nice milestone reached. Keep building momentum at your pace.';
    case 'idle':
    default:
      return 'Your money. Understood.';
  }
}

export function buildHomeCompanionAccessibilityLabel(message?: string): string {
  const trimmed = message?.trim().replace(/[.]+$/, '');
  if (!trimmed) {
    return 'Open Nemo companion';
  }
  return `Nemo: ${trimmed}. Tap to open Nemo.`;
}

export interface PlanCoachingStrip {
  state: NemoState;
  title: string;
  message: string;
  prompt?: string;
}

export function selectPlanCoachingStrip(input: {
  celebrationMsg: string | null;
  overBudgetCategories: string[];
}): PlanCoachingStrip | null {
  if (input.overBudgetCategories.length > 0) {
    const primary = input.overBudgetCategories[0];
    const extraCount = input.overBudgetCategories.length - 1;
    const message =
      extraCount > 0
        ? `${primary} and ${extraCount} other ${extraCount === 1 ? 'budget is' : 'budgets are'} over limit. Tap to ask Nemo to review.`
        : `${primary} is over limit this period. Tap to ask Nemo to review.`;
    return {
      state: 'concerned',
      title: 'Budget needs attention',
      message,
      prompt: `Help me understand my ${primary} budget spending this period.`,
    };
  }
  if (input.celebrationMsg) {
    return {
      state: 'celebrating',
      title: 'Milestone reached',
      message: input.celebrationMsg,
    };
  }
  return null;
}
