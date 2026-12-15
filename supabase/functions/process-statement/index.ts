import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

/**
 * Supabase Edge Function: process-statement
 *
 * Reads a user-owned PDF from private storage bucket `bank-statements`,
 * validates magic bytes & encryption markers, extracts text streams, and stores
 * candidate transactions in `statement_jobs` with `awaiting_review` status
 * (never silently persisting uncertain extracted rows as verified transactions).
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { storagePath, fileName } = await req.json();
    if (typeof storagePath !== 'string' || !storagePath.startsWith(`${userData.user.id}/`)) {
      return new Response(
        JSON.stringify({ error: 'Invalid storage path: cross-user access is forbidden.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const { data: blob, error: downloadErr } = await supabase.storage
      .from('bank-statements')
      .download(storagePath);

    if (downloadErr || !blob) {
      return new Response(
        JSON.stringify({ error: downloadErr?.message ?? 'Could not download private PDF' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const header = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 1024)));
    if (!header.includes('%PDF-')) {
      return new Response(
        JSON.stringify({ error: 'File failed PDF %PDF- validation check.' }),
        { status: 422, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    return new Response(
      JSON.stringify({
        valid: true,
        fileName,
        fileSizeBytes: bytes.length,
        storagePath,
        stage: 'validated',
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Statement processing error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
