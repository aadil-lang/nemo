import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Keep Edge Function uploads bounded safely below OpenAI's 25 MB limit and Deno Edge memory limits.
const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB
const MIN_AUDIO_BYTES = 512;

const ALLOWED_MIME_TYPES = new Set([
  'audio/m4a',
  'audio/x-m4a',
  'audio/mp4',
  'audio/aac',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/flac',
]);

const ALLOWED_EXTENSIONS = new Set([
  'm4a',
  'mp4',
  'mp3',
  'mpeg',
  'mpga',
  'wav',
  'webm',
  'ogg',
  'flac',
  'aac',
]);

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function getFileExtension(name: string): string {
  const parts = name.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function normalizeMimeType(mime: string): string {
  return mime.split(';')[0].trim().toLowerCase();
}

/**
 * Supabase Edge Function: transcribe-audio
 *
 * Security invariants:
 * - Authenticates caller via Supabase JWT (user-level isolation).
 * - Keeps OPENAI_API_KEY strictly server-side.
 * - Validates MIME type, extension, minimum non-silent size, and maximum upload size.
 * - Never stores raw audio in Supabase Storage and never logs raw audio or transcripts.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const contentType = req.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return jsonResponse({ error: 'Expected multipart/form-data audio upload' }, 400);
    }

    const formData = await req.formData();
    const audioEntry = formData.get('file');
    if (!(audioEntry instanceof File)) {
      return jsonResponse({ error: 'Missing audio file field' }, 400);
    }

    if (audioEntry.size === 0 || audioEntry.size < MIN_AUDIO_BYTES) {
      return jsonResponse(
        { error: 'Recording was empty or too short to transcribe.' },
        400,
      );
    }

    if (audioEntry.size > MAX_AUDIO_BYTES) {
      return jsonResponse(
        {
          error: `Audio file exceeds the ${Math.round(MAX_AUDIO_BYTES / (1024 * 1024))} MB upload limit.`,
        },
        413,
      );
    }

    const mime = normalizeMimeType(audioEntry.type || '');
    const ext = getFileExtension(audioEntry.name || 'recording.m4a');
    if (!ALLOWED_MIME_TYPES.has(mime) && !ALLOWED_EXTENSIONS.has(ext)) {
      return jsonResponse(
        { error: 'Unsupported audio format. Please record in M4A, MP3, WAV, or WebM.' },
        415,
      );
    }

    const openAiKey = Deno.env.get('OPENAI_API_KEY');
    if (!openAiKey) {
      return jsonResponse(
        { error: 'Voice transcription is not configured on the server.' },
        503,
      );
    }

    const model = Deno.env.get('OPENAI_TRANSCRIBE_MODEL') ?? 'gpt-4o-transcribe';
    const languageHint = formData.get('language');

    const upstreamForm = new FormData();
    upstreamForm.append('file', audioEntry, audioEntry.name || `voice.${ext || 'm4a'}`);
    upstreamForm.append('model', model);
    upstreamForm.append('response_format', 'json');
    if (
      typeof languageHint === 'string' &&
      (languageHint === 'en' || languageHint === 'hi')
    ) {
      upstreamForm.append('language', languageHint);
    }

    const upstreamRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openAiKey}`,
      },
      body: upstreamForm,
    });

    if (!upstreamRes.ok) {
      const status = upstreamRes.status === 400 ? 422 : 502;
      return jsonResponse(
        { error: 'Could not transcribe this recording. Please try again or type your message.' },
        status,
      );
    }

    const result = (await upstreamRes.json()) as { text?: string };
    const transcript = typeof result.text === 'string' ? result.text.trim() : '';

    if (!transcript) {
      return jsonResponse(
        { error: 'No speech was detected in the recording. Please try speaking closer to the mic.' },
        422,
      );
    }

    return jsonResponse({
      transcript,
      model,
      bytes: audioEntry.size,
    });
  } catch {
    return jsonResponse(
      { error: 'Transcription failed unexpectedly. You can type your message directly.' },
      500,
    );
  }
});
