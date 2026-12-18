import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import * as Speech from 'expo-speech';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import {
  cleanupTemporaryAudioFile,
  getAudioFileSizeBytes,
  transcribeAudioFile,
} from '../services/voice/transcriptionClient';
import {
  canStartRecording,
  INITIAL_VOICE_FLOW_STATE,
  MAX_RECORDING_DURATION_MS,
  shouldAutoSpeakResponse,
  validateRecordedAudio,
  VoiceFlowState,
  VoiceLanguagePreference,
} from '../services/voice/voiceHelpers';

export interface UseVoiceConversationOptions {
  accessToken?: string | null;
  locale?: string;
  languagePref?: VoiceLanguagePreference;
  speechRate?: number;
}

export function useVoiceConversation(options: UseVoiceConversationOptions) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 200);

  const [state, setState] = useState<VoiceFlowState>(INITIAL_VOICE_FLOW_STATE);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const mountedRef = useRef(true);
  const activeUriRef = useRef<string | null>(null);
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;

  const stopSpeech = useCallback(() => {
    try {
      Speech.stop();
    } catch {
      // ignore if speech engine unavailable
    }
    if (mountedRef.current) {
      setIsSpeaking(false);
    }
  }, []);

  const speakText = useCallback(
    (
      text: string,
      speakOptions: {
        force?: boolean;
        speakEnabled?: boolean;
        isSensitive?: boolean;
        onError?: (msg: string) => void;
      } = {},
    ) => {
      const clean = text.trim();
      if (!clean) return;
      if (!speakOptions.force) {
        const allowed = shouldAutoSpeakResponse(clean, Boolean(speakOptions.speakEnabled), {
          isSensitive: speakOptions.isSensitive,
        });
        if (!allowed) return;
      }

      const speechLang =
        options.languagePref === 'hi'
          ? 'hi-IN'
          : options.languagePref === 'en'
            ? options.locale || 'en-IN'
            : options.locale || 'en-IN';

      try {
        Speech.stop();
        Speech.speak(clean, {
          language: speechLang,
          rate: options.speechRate ?? 0.96,
          onStart: () => {
            if (mountedRef.current) setIsSpeaking(true);
          },
          onDone: () => {
            if (mountedRef.current) setIsSpeaking(false);
          },
          onStopped: () => {
            if (mountedRef.current) setIsSpeaking(false);
          },
          onError: () => {
            if (mountedRef.current) setIsSpeaking(false);
            speakOptions.onError?.('Unable to play spoken response on this device.');
          },
        });
      } catch {
        if (mountedRef.current) setIsSpeaking(false);
        speakOptions.onError?.('Speech playback is unavailable on this device.');
      }
    },
    [options.languagePref, options.locale, options.speechRate],
  );

  const releaseRecorderAndAudioMode = useCallback(async () => {
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: false,
      });
    } catch {
      // ignore on web/unsupported
    }
  }, []);

  const cancelVoiceFlow = useCallback(async () => {
    const uriToDelete = activeUriRef.current ?? recorder.uri;
    activeUriRef.current = null;
    if (phaseRef.current === 'recording') {
      try {
        await recorder.stop();
      } catch {
        // ignore stop error on cancel
      }
      await releaseRecorderAndAudioMode();
    }
    await cleanupTemporaryAudioFile(uriToDelete);
    if (mountedRef.current) {
      setState(INITIAL_VOICE_FLOW_STATE);
    }
  }, [recorder, releaseRecorderAndAudioMode]);

  const stopAndTranscribe = useCallback(async () => {
    if (phaseRef.current !== 'recording') return;

    const recordedDuration = recorderState.durationMillis;
    let uri: string | null = null;
    try {
      await recorder.stop();
      uri = recorder.uri ?? activeUriRef.current;
      activeUriRef.current = uri;
    } catch {
      await releaseRecorderAndAudioMode();
      await cleanupTemporaryAudioFile(activeUriRef.current);
      activeUriRef.current = null;
      if (mountedRef.current) {
        setState({
          ...INITIAL_VOICE_FLOW_STATE,
          phase: 'error',
          errorMessage: 'Recording stopped unexpectedly. Please try again.',
        });
      }
      return;
    }

    await releaseRecorderAndAudioMode();

    const sizeBytes = uri ? getAudioFileSizeBytes(uri) : null;
    const validation = validateRecordedAudio({
      uri,
      durationMs: recordedDuration,
      sizeBytes,
    });
    if (!validation.ok) {
      await cleanupTemporaryAudioFile(uri);
      activeUriRef.current = null;
      if (mountedRef.current) {
        setState({
          ...INITIAL_VOICE_FLOW_STATE,
          phase: 'error',
          errorMessage: validation.reason,
        });
      }
      return;
    }

    if (mountedRef.current) {
      setState((prev) => ({
        ...prev,
        phase: 'transcribing',
        durationMs: recordedDuration,
        errorMessage: null,
      }));
    }

    try {
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
      const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
      const res = await transcribeAudioFile({
        uri: uri!,
        mimeType: Platform.OS === 'web' ? 'audio/webm' : 'audio/m4a',
        fileName: Platform.OS === 'web' ? 'voice-note.webm' : 'voice-note.m4a',
        language: options.languagePref,
        accessToken: options.accessToken ?? '',
        supabaseUrl,
        supabaseAnonKey,
      });

      await cleanupTemporaryAudioFile(uri);
      activeUriRef.current = null;

      if (mountedRef.current) {
        setState({
          phase: 'reviewing',
          transcriptDraft: res.transcript,
          errorMessage: null,
          durationMs: recordedDuration,
          permissionDenied: false,
          isSubmittingConfirmed: false,
        });
      }
    } catch (err) {
      await cleanupTemporaryAudioFile(uri);
      activeUriRef.current = null;
      if (mountedRef.current) {
        setState({
          ...INITIAL_VOICE_FLOW_STATE,
          phase: 'error',
          errorMessage:
            err instanceof Error
              ? err.message
              : 'Could not transcribe recording. Please try again or type your message.',
        });
      }
    }
  }, [
    recorder,
    recorderState.durationMillis,
    releaseRecorderAndAudioMode,
    options.languagePref,
    options.accessToken,
  ]);

  const startRecording = useCallback(async () => {
    if (!canStartRecording(phaseRef.current)) return;

    stopSpeech();
    setState({
      ...INITIAL_VOICE_FLOW_STATE,
      phase: 'requesting_permission',
    });

    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        if (mountedRef.current) {
          setState({
            ...INITIAL_VOICE_FLOW_STATE,
            phase: 'error',
            permissionDenied: true,
            errorMessage:
              'Microphone access was not granted. Enable microphone permission in device settings or type your message below.',
          });
        }
        return;
      }

      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
      });

      await recorder.prepareToRecordAsync();
      recorder.record();
      activeUriRef.current = recorder.uri;

      if (mountedRef.current) {
        setState({
          ...INITIAL_VOICE_FLOW_STATE,
          phase: 'recording',
        });
      }
    } catch {
      await releaseRecorderAndAudioMode();
      if (mountedRef.current) {
        setState({
          ...INITIAL_VOICE_FLOW_STATE,
          phase: 'error',
          errorMessage:
            'Could not start microphone recording on this device. You can type your message directly below.',
        });
      }
    }
  }, [recorder, releaseRecorderAndAudioMode, stopSpeech]);

  // Enforce maximum recording duration automatically
  useEffect(() => {
    if (
      state.phase === 'recording' &&
      recorderState.isRecording &&
      recorderState.durationMillis >= MAX_RECORDING_DURATION_MS
    ) {
      stopAndTranscribe();
    }
  }, [
    state.phase,
    recorderState.isRecording,
    recorderState.durationMillis,
    stopAndTranscribe,
  ]);

  // Stop & clean up if app backgrounds during an active recording
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState !== 'active' && phaseRef.current === 'recording') {
        cancelVoiceFlow().then(() => {
          if (mountedRef.current) {
            setState({
              ...INITIAL_VOICE_FLOW_STATE,
              phase: 'error',
              errorMessage: 'Recording was cancelled when the app moved to the background.',
            });
          }
        });
      }
    });
    return () => sub.remove();
  }, [cancelVoiceFlow]);

  // Cleanup on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      try {
        Speech.stop();
      } catch {
        // ignore
      }
      if (phaseRef.current === 'recording') {
        recorder.stop().catch(() => {});
      }
      cleanupTemporaryAudioFile(activeUriRef.current).catch(() => {});
    };
  }, [recorder]);

  const setTranscriptDraft = useCallback((transcriptDraft: string) => {
    setState((prev) => ({ ...prev, transcriptDraft }));
  }, []);

  const setSubmittingConfirmed = useCallback((isSubmittingConfirmed: boolean) => {
    setState((prev) => ({ ...prev, isSubmittingConfirmed }));
  }, []);

  const resetVoiceFlow = useCallback(() => {
    setState(INITIAL_VOICE_FLOW_STATE);
  }, []);

  return {
    voiceState: state,
    recordingDurationMs:
      state.phase === 'recording' ? recorderState.durationMillis : state.durationMs,
    isRecordingActive: state.phase === 'recording' && recorderState.isRecording,
    isSpeaking,
    startRecording,
    stopAndTranscribe,
    cancelVoiceFlow,
    setTranscriptDraft,
    setSubmittingConfirmed,
    resetVoiceFlow,
    speakText,
    stopSpeech,
  };
}
