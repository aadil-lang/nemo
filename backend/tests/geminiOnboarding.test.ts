import test from 'node:test';
import assert from 'node:assert/strict';
import { createGeminiOnboardingAdapter } from '../src/agent/geminiOnboarding';
import { createConversationalOnboardingState } from '../../src/services/onboarding/conversationalOnboardingTransitions';

const state = createConversationalOnboardingState({ authenticatedUserId: 'u', threadId: 'u:onboarding' });

test('Gemini adapter parses valid structured output and rejects malformed output', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ decisionId: 'd', sourceMessageId: 'm', kind: 'finish', extraction: { candidates: [], ambiguities: [] } }) }] } }] }), { status: 200 });
  try { const result = await createGeminiOnboardingAdapter({ apiKey: 'test', model: 'gemini-2.5-flash', timeoutMs: 1000 }).decide({ state, message: 'finish', sourceMessageId: 'm' }); assert.equal(result.kind, 'finish'); }
  finally { globalThis.fetch = original; }
  globalThis.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{bad' }] } }] }), { status: 200 });
  try { await assert.rejects(() => createGeminiOnboardingAdapter({ apiKey: 'test', model: 'gemini-2.5-flash', timeoutMs: 1000 }).decide({ state, message: 'x', sourceMessageId: 'm2' }), /malformed|invalid/); }
  finally { globalThis.fetch = original; }
});

test('Gemini adapter requests Nemo schema and accepts every decision kind with typed multi-field extraction', async () => {
  const original = globalThis.fetch;
  let request: any;
  const kinds = ['continue', 'clarify', 'summarize', 'change_topic', 'finish'];
  globalThis.fetch = async (_input, init) => {
    request = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ decisionId: 'decision-1', sourceMessageId: 'm', kind: 'continue', stage: 'income', extraction: { candidates: [{ field: 'employmentType', value: 'engineer', sourceMessageId: 'm' }, { field: 'monthlyIncomeEstimate', value: 80000, sourceMessageId: 'm' }], ambiguities: [] }, nextQuestion: null }) }] } }] }), { status: 200 });
  };
  try {
    for (const kind of kinds) {
      globalThis.fetch = async (_input, init) => {
        request = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ decisionId: `decision-${kind}`, sourceMessageId: 'm', kind, extraction: { candidates: [{ field: 'employmentType', value: 'engineer', sourceMessageId: 'm' }, { field: 'monthlyIncomeEstimate', value: 80000, sourceMessageId: 'm' }], ambiguities: [] }, nextQuestion: null }) }] } }] }), { status: 200 });
      };
      const result = await createGeminiOnboardingAdapter({ apiKey: 'test', model: 'gemini-3.6-flash', timeoutMs: 1000 }).decide({ state, message: 'I am an engineer and earn 80000 monthly.', sourceMessageId: 'm' });
      assert.equal(result.kind, kind);
      assert.equal(result.extraction.candidates.length, 2);
    }
    assert.equal(request.generationConfig.responseMimeType, 'application/json');
    assert.ok(request.generationConfig.responseJsonSchema);
    assert.match(request.contents[0].parts[0].text, /Do not use alternate keys/);
  } finally { globalThis.fetch = original; }
});

test('Gemini adapter rejects invalid field, ambiguity, and question shapes before transitions', async () => {
  const original = globalThis.fetch;
  const invalidResponses = [
    { decisionId: 'd', kind: 'continue', extraction: { candidates: [{ field: 'not_a_field', value: 'x', sourceMessageId: 'm' }], ambiguities: [] } },
    { decisionId: 'd', kind: 'clarify', extraction: { candidates: [], ambiguities: [{ id: 'a', field: 'monthlyIncomeEstimate', reason: 'unknown', message: 'x', candidateValues: [], sourceMessageId: 'm' }] } },
    { decisionId: 'd', kind: 'continue', extraction: { candidates: [], ambiguities: [] }, nextQuestion: { id: 'q', stage: 'income', field: 'monthlyIncomeEstimate', prompt: 12, reason: 'x' } },
  ];
  try {
    for (const invalid of invalidResponses) {
      globalThis.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(invalid) }] } }] }), { status: 200 });
      await assert.rejects(() => createGeminiOnboardingAdapter({ apiKey: 'test', model: 'gemini-3.6-flash', timeoutMs: 1000 }).decide({ state, message: 'x', sourceMessageId: 'm' }), /invalid onboarding decision/);
    }
  } finally { globalThis.fetch = original; }
});

test('Gemini adapter rejects empty or unexpected envelopes and does not retry HTTP errors', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => { calls += 1; return new Response(JSON.stringify({ candidates: [] }), { status: 200 }); };
    await assert.rejects(() => createGeminiOnboardingAdapter({ apiKey: 'test', model: 'gemini-3.6-flash', timeoutMs: 1000 }).decide({ state, message: 'x', sourceMessageId: 'm' }), /empty onboarding response/);
    globalThis.fetch = async () => { calls += 1; return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), { status: 503 }); };
    await assert.rejects(() => createGeminiOnboardingAdapter({ apiKey: 'test', model: 'gemini-3.6-flash', timeoutMs: 1000 }).decide({ state, message: 'x', sourceMessageId: 'm' }), /status 503/);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = original; }
});
