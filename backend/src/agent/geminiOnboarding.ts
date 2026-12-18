import { CONVERSATIONAL_ONBOARDING_FIELD_KEYS } from '../../../src/services/onboarding/conversationalOnboardingContracts';
import type { ConversationDecision, ConversationalOnboardingState, OnboardingExtractionResult } from '../../../src/services/onboarding/conversationalOnboardingContracts';

export interface GeminiOnboardingAdapter { decide(input: { state: ConversationalOnboardingState; message: string; sourceMessageId: string }): Promise<ConversationDecision>; }
export interface OnboardingProvider { decide(input: { state: ConversationalOnboardingState; message: string; sourceMessageId: string }): Promise<ConversationDecision>; }
function record(value: unknown): Record<string, unknown> | null { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null; }
const DECISION_KINDS = ['continue', 'clarify', 'summarize', 'change_topic', 'finish'] as const;
const STAGES = ['welcome', 'habits', 'income', 'priorities', 'goals', 'consent', 'review'] as const;
const CLARIFICATION_REASONS = ['ambiguous_amount', 'ambiguous_date', 'ambiguous_value', 'invalid_value'] as const;
export const ONBOARDING_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    decisionId: { type: 'string' },
    sourceMessageId: { type: 'string' },
    kind: { type: 'string', enum: [...DECISION_KINDS] },
    stage: { type: 'string', enum: [...STAGES] },
    summary: { type: 'string' },
    extraction: {
      type: 'object',
      properties: {
        candidates: { type: 'array', items: { type: 'object', properties: { field: { type: 'string', enum: [...CONVERSATIONAL_ONBOARDING_FIELD_KEYS] }, value: {}, sourceMessageId: { type: 'string' } }, required: ['field', 'value', 'sourceMessageId'] } },
        ambiguities: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, field: { type: 'string', enum: [...CONVERSATIONAL_ONBOARDING_FIELD_KEYS] }, reason: { type: 'string', enum: [...CLARIFICATION_REASONS] }, message: { type: 'string' }, candidateValues: { type: 'array', items: { type: 'string' } }, sourceMessageId: { type: 'string' } }, required: ['id', 'field', 'reason', 'message', 'candidateValues', 'sourceMessageId'] } },
      },
      required: ['candidates', 'ambiguities'],
    },
    nextQuestion: { type: 'object', properties: { id: { type: 'string' }, stage: { type: 'string', enum: [...STAGES] }, field: { type: 'string', enum: [...CONVERSATIONAL_ONBOARDING_FIELD_KEYS] }, prompt: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'stage', 'prompt', 'reason'] },
  },
  required: ['decisionId', 'kind', 'extraction'],
} as const;

function invalidDecision(provider = 'Onboarding provider'): Error { return new Error(`${provider} returned an invalid onboarding decision.`); }
function nonEmptyString(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }
function oneOf<T extends readonly string[]>(value: unknown, values: T): value is T[number] { return typeof value === 'string' && values.includes(value); }
export function parseOnboardingDecision(value: unknown, sourceMessageId: string, provider = 'Onboarding provider'): ConversationDecision {
  const item = record(value); const extraction = record(item?.extraction);
  if (!item || !nonEmptyString(item.decisionId) || !oneOf(item.kind, DECISION_KINDS) || !extraction || !Array.isArray(extraction.candidates) || !Array.isArray(extraction.ambiguities)) throw invalidDecision(provider);
  const candidates = extraction.candidates.map((candidate) => {
    const entry = record(candidate);
    if (!entry || !oneOf(entry.field, CONVERSATIONAL_ONBOARDING_FIELD_KEYS) || entry.sourceMessageId !== sourceMessageId || !('value' in entry)) throw invalidDecision(provider);
    return entry;
  });
  const ambiguities = extraction.ambiguities.map((ambiguity) => {
    const entry = record(ambiguity);
    if (!entry || !nonEmptyString(entry.id) || !oneOf(entry.field, CONVERSATIONAL_ONBOARDING_FIELD_KEYS) || !oneOf(entry.reason, CLARIFICATION_REASONS) || !nonEmptyString(entry.message) || !Array.isArray(entry.candidateValues) || !entry.candidateValues.every(nonEmptyString) || entry.sourceMessageId !== sourceMessageId) throw invalidDecision(provider);
    return entry;
  });
  const nextQuestion = item.nextQuestion === undefined || item.nextQuestion === null ? undefined : record(item.nextQuestion);
  if (nextQuestion && (!nonEmptyString(nextQuestion.id) || !oneOf(nextQuestion.stage, STAGES) || (nextQuestion.field !== undefined && nextQuestion.field !== null && !oneOf(nextQuestion.field, CONVERSATIONAL_ONBOARDING_FIELD_KEYS)) || !nonEmptyString(nextQuestion.prompt) || !nonEmptyString(nextQuestion.reason))) throw invalidDecision(provider);
  if (item.stage !== undefined && !oneOf(item.stage, STAGES)) throw invalidDecision(provider);
  if (item.summary !== undefined && typeof item.summary !== 'string') throw invalidDecision(provider);
  if (item.sourceMessageId !== undefined && item.sourceMessageId !== sourceMessageId) throw invalidDecision(provider);
  return { decisionId: item.decisionId, sourceMessageId, kind: item.kind, stage: item.stage as ConversationDecision['stage'] | undefined, extraction: { candidates, ambiguities } as unknown as OnboardingExtractionResult, nextQuestion: nextQuestion as unknown as ConversationDecision['nextQuestion'], summary: item.summary as string | undefined };
}
export function buildOnboardingPrompt(input: { state: ConversationalOnboardingState; message: string; sourceMessageId: string }): string {
  return ['Return exactly one JSON object matching this shape: {"decisionId":"string","sourceMessageId":"string","kind":"continue|clarify|summarize|change_topic|finish","stage":"welcome|habits|income|priorities|goals|consent|review","extraction":{"candidates":[{"field":"typed field name","value":"explicit value","sourceMessageId":"same source id"}],"ambiguities":[]},"nextQuestion":null,"summary":"optional string"}.', 'Do not use alternate keys such as decision, extractedEntities, entities, or facts.', 'Never invent facts; extract only explicit user-provided information.', 'Use typed onboarding field names, preserve sourceMessageId, and return at most one nextQuestion.', 'Missing fields never require questions; the user may finish with an empty profile.', `sourceMessageId: ${input.sourceMessageId}`, `state: ${JSON.stringify({ stage: input.state.stage, status: input.state.status, profile: input.state.profile, pendingClarifications: input.state.pendingClarifications, skippedFields: input.state.skippedFields })}`, `message: ${input.message}`].join('\n');
}
export function createGeminiOnboardingAdapter(options: { apiKey?: string; model: string; timeoutMs: number }): GeminiOnboardingAdapter {
  return { async decide(input) {
    if (!options.apiKey) throw new Error('Gemini onboarding provider is not configured.');
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': options.apiKey }, signal: controller.signal, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: buildOnboardingPrompt(input) }] }], generationConfig: { responseMimeType: 'application/json', responseJsonSchema: ONBOARDING_RESPONSE_SCHEMA, thinkingConfig: { thinkingLevel: 'minimal' }, maxOutputTokens: 2048 } }) });
      if (!response.ok) throw new Error(`Gemini onboarding request failed with status ${response.status}.`);
      const body = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }; const text = body.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) throw new Error('Gemini returned an empty onboarding response.');
      try { return parseOnboardingDecision(JSON.parse(text), input.sourceMessageId, 'Gemini'); } catch (error) { if (error instanceof Error && error.message.startsWith('Gemini returned')) throw error; throw new Error('Gemini returned malformed onboarding JSON.'); }
    } finally { clearTimeout(timer); }
  } };
}
