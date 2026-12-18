import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroqOnboardingAdapter } from '../src/agent/groqOnboarding';
import { createConversationalOnboardingState } from '../../src/services/onboarding/conversationalOnboardingTransitions';

const state = createConversationalOnboardingState({ authenticatedUserId: 'groq-test-user', threadId: 'groq-test-user:onboarding' });
const input = { state, message: 'I am an engineer and earn 80000 monthly.', sourceMessageId: 'groq-message-1' };

function validResponse() {
  return { decisionId: 'groq-decision-1', sourceMessageId: input.sourceMessageId, kind: 'continue', stage: 'income', extraction: { candidates: [{ field: 'employmentType', value: 'engineer', sourceMessageId: input.sourceMessageId }, { field: 'monthlyIncomeEstimate', value: 80000, sourceMessageId: input.sourceMessageId }], ambiguities: [] }, nextQuestion: { id: 'groq-question-1', stage: 'goals', field: 'primaryGoalTitle', prompt: 'What would you like to save for?', reason: 'This helps Nemo understand your priority.' } };
}

test('Groq adapter sends OpenAI-compatible JSON Schema request and validates structured response', async () => {
  const original = globalThis.fetch;
  let request: any;
  globalThis.fetch = async (_input, init) => {
    request = { input: String(_input), init };
    return new Response(JSON.stringify({ id: 'chatcmpl-test', model: 'openai/gpt-oss-120b', choices: [{ message: { role: 'assistant', content: JSON.stringify(validResponse()) }, finish_reason: 'stop' }] }), { status: 200 });
  };
  try {
    const result = await createGroqOnboardingAdapter({ apiKey: 'test', model: 'openai/gpt-oss-120b', timeoutMs: 1000 }).decide(input);
    const body = JSON.parse(String(request.init.body));
    assert.equal(result.kind, 'continue');
    assert.equal(result.extraction.candidates.length, 2);
    assert.equal(result.nextQuestion?.field, 'primaryGoalTitle');
    assert.equal(body.model, 'openai/gpt-oss-120b');
    assert.deepEqual(body.response_format, { type: 'json_schema', json_schema: { name: 'nemo_conversation_decision', strict: false, schema: body.response_format.json_schema.schema } });
    assert.equal(request.init.headers.authorization, 'Bearer test');
  } finally { globalThis.fetch = original; }
});

test('Groq adapter rejects malformed JSON and invalid source references', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: '{bad' } }] }), { status: 200 });
    await assert.rejects(() => createGroqOnboardingAdapter({ apiKey: 'test', model: 'openai/gpt-oss-120b', timeoutMs: 1000 }).decide(input), /malformed onboarding JSON/);
    globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ...validResponse(), extraction: { ...validResponse().extraction, candidates: [{ ...validResponse().extraction.candidates[0], sourceMessageId: 'other-message' }] } }) } }] }), { status: 200 });
    await assert.rejects(() => createGroqOnboardingAdapter({ apiKey: 'test', model: 'openai/gpt-oss-120b', timeoutMs: 1000 }).decide(input), /invalid onboarding decision/);
  } finally { globalThis.fetch = original; }
});

test('Groq adapter handles missing key, rate limits, and timeout without retries', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => { calls += 1; return new Response('{}', { status: 200 }); };
    await assert.rejects(() => createGroqOnboardingAdapter({ model: 'openai/gpt-oss-120b', timeoutMs: 1000 }).decide(input), /not configured/);
    globalThis.fetch = async () => { calls += 1; return new Response('{}', { status: 429 }); };
    await assert.rejects(() => createGroqOnboardingAdapter({ apiKey: 'test', model: 'openai/gpt-oss-120b', timeoutMs: 1000 }).decide(input), /status 429/);
    globalThis.fetch = async (_input, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
    await assert.rejects(() => createGroqOnboardingAdapter({ apiKey: 'test', model: 'openai/gpt-oss-120b', timeoutMs: 20 }).decide(input), /Abort|aborted/);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});
