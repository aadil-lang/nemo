import { NemoState } from '../../types/domain';

export const MIN_RECORDING_DURATION_MS = 600;
export const MAX_RECORDING_DURATION_MS = 90_000;
export const MAX_TRANSCRIPTION_BYTES = 10 * 1024 * 1024; // 10 MB Edge Function safe cap
export const MAX_AUTO_SPEAK_CHARS = 320;

export type VoiceFlowPhase =
  | 'idle'
  | 'requesting_permission'
  | 'recording'
  | 'transcribing'
  | 'reviewing'
  | 'error';

export type VoiceLanguagePreference = 'auto' | 'en' | 'hi';

export interface VoiceFlowState {
  phase: VoiceFlowPhase;
  transcriptDraft: string;
  errorMessage: string | null;
  durationMs: number;
  permissionDenied: boolean;
  isSubmittingConfirmed: boolean;
}

export const INITIAL_VOICE_FLOW_STATE: VoiceFlowState = {
  phase: 'idle',
  transcriptDraft: '',
  errorMessage: null,
  durationMs: 0,
  permissionDenied: false,
  isSubmittingConfirmed: false,
};

export function validateRecordedAudio(input: {
  uri: string | null | undefined;
  durationMs: number;
  sizeBytes?: number | null;
}): { ok: true } | { ok: false; reason: string } {
  if (!input.uri || !input.uri.trim()) {
    return { ok: false, reason: 'No audio recording was captured. Please try again.' };
  }
  if (!Number.isFinite(input.durationMs) || input.durationMs < MIN_RECORDING_DURATION_MS) {
    return {
      ok: false,
      reason: 'Recording was too short. Hold or speak for at least a second.',
    };
  }
  if (input.durationMs > MAX_RECORDING_DURATION_MS) {
    return {
      ok: false,
      reason: 'Recording exceeded the 90-second limit. Please keep voice notes concise.',
    };
  }
  if (typeof input.sizeBytes === 'number') {
    if (input.sizeBytes <= 0) {
      return { ok: false, reason: 'Recorded audio file was empty.' };
    }
    if (input.sizeBytes > MAX_TRANSCRIPTION_BYTES) {
      return {
        ok: false,
        reason: 'Recording exceeds the 10 MB upload limit. Please try a shorter message.',
      };
    }
  }
  return { ok: true };
}

export function canStartRecording(phase: VoiceFlowPhase): boolean {
  return phase === 'idle' || phase === 'error';
}

export function canSubmitTranscript(state: VoiceFlowState): boolean {
  return (
    state.phase === 'reviewing' &&
    state.transcriptDraft.trim().length > 0 &&
    !state.isSubmittingConfirmed
  );
}

export function shouldAutoSpeakResponse(
  text: string,
  speakEnabled: boolean,
  options: { isSensitive?: boolean } = {},
): boolean {
  if (!speakEnabled) return false;
  if (options.isSensitive) return false;
  const clean = text.trim();
  if (!clean) return false;
  return clean.length <= MAX_AUTO_SPEAK_CHARS;
}

export function mapVoicePhaseToNemoState(
  phase: VoiceFlowPhase,
  isSubmittingToNemo: boolean,
): NemoState {
  if (phase === 'recording') return 'listening';
  if (phase === 'transcribing' || isSubmittingToNemo) return 'thinking';
  if (phase === 'error') return 'concerned';
  return 'idle';
}

export function formatRecordingDuration(durationMs: number): string {
  const totalSec = Math.max(0, Math.floor(durationMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
