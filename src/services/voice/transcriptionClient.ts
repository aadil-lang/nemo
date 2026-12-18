import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { VoiceLanguagePreference } from './voiceHelpers';

export interface TranscribeAudioRequest {
  uri: string;
  mimeType?: string;
  fileName?: string;
  language?: VoiceLanguagePreference;
  accessToken: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  fetchFn?: typeof fetch;
}

export interface TranscribeAudioResponse {
  transcript: string;
  model?: string;
  bytes?: number;
}

export function getAudioFileSizeBytes(uri: string): number | null {
  if (Platform.OS === 'web') return null;
  try {
    const file = new File(uri);
    return typeof file.size === 'number' ? file.size : null;
  } catch {
    return null;
  }
}

export async function cleanupTemporaryAudioFile(uri: string | null | undefined): Promise<void> {
  if (!uri || Platform.OS === 'web') return;
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort cleanup of temporary recording
  }
}

export async function transcribeAudioFile(
  req: TranscribeAudioRequest,
): Promise<TranscribeAudioResponse> {
  if (!req.accessToken) {
    throw new Error('Sign in with your Nemo account to use server-side voice transcription.');
  }
  if (!req.supabaseUrl || !req.supabaseAnonKey) {
    throw new Error('Supabase configuration is unavailable for voice transcription.');
  }

  const fetchImpl = req.fetchFn ?? fetch;
  const endpoint = `${req.supabaseUrl.replace(/\/+$/, '')}/functions/v1/transcribe-audio`;
  const fileName = req.fileName ?? 'voice-note.m4a';
  const mimeType = req.mimeType ?? 'audio/m4a';

  const formData = new FormData();
  if (Platform.OS === 'web') {
    const blobRes = await fetchImpl(req.uri);
    const blob = await blobRes.blob();
    formData.append('file', blob, fileName);
  } else {
    formData.append('file', {
      uri: req.uri,
      type: mimeType,
      name: fileName,
    } as unknown as Blob);
  }

  if (req.language && req.language !== 'auto') {
    formData.append('language', req.language);
  }

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${req.accessToken}`,
      apikey: req.supabaseAnonKey,
    },
    body: formData,
  });

  let payload: { transcript?: string; model?: string; bytes?: number; error?: string } = {};
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    // non-JSON response
  }

  if (!response.ok) {
    throw new Error(
      payload.error || 'Could not transcribe audio right now. Please try again or type your message.',
    );
  }

  const transcript = typeof payload.transcript === 'string' ? payload.transcript.trim() : '';
  if (!transcript) {
    throw new Error('No speech was recognised. Please try again or type your message.');
  }

  return {
    transcript,
    model: payload.model,
    bytes: payload.bytes,
  };
}
