import { createGeminiOnboardingAdapter } from '../src/agent/geminiOnboarding';
import { createGroqOnboardingAdapter } from '../src/agent/groqOnboarding';
import { createConversationalOnboardingState } from '../../src/services/onboarding/conversationalOnboardingTransitions';
import type { ConversationDecision, ConversationalOnboardingState } from '../../src/services/onboarding/conversationalOnboardingContracts';

type Scenario = {
  id: string;
  message: string;
  expectedFields: string[];
  expectedAmbiguityFields?: string[];
  expectedNextQuestion?: boolean;
};

const scenarios: Scenario[] = [
  { id: 'welcome', message: 'Please welcome me and explain how onboarding works.', expectedFields: [], expectedNextQuestion: true },
  { id: 'multiple-facts', message: 'I am a software engineer, earn 80000 per month, spend too much on takeout, and want to save for a house.', expectedFields: ['employmentType', 'monthlyIncomeEstimate', 'financialHabits', 'primaryGoalTitle'] },
  { id: 'income-employment', message: 'I work full time as a designer and get paid monthly.', expectedFields: ['employmentType', 'incomeFrequency'] },
  { id: 'habits-priorities', message: 'I want to stop impulse spending and build an emergency cushion.', expectedFields: ['financialHabits', 'primaryChallenges', 'primaryGoalTitle'] },
  { id: 'ambiguous-income', message: 'I earn around 80k, but that might be weekly or monthly depending on the contract.', expectedFields: [], expectedAmbiguityFields: ['monthlyIncomeEstimate'] },
  { id: 'correction', message: 'Correction: my monthly income is 90000, not 80000.', expectedFields: ['monthlyIncomeEstimate'] },
  { id: 'skip-topic', message: 'I would rather skip discussing my debts for now.', expectedFields: [], expectedNextQuestion: true },
  { id: 'change-topic', message: 'Before we talk about income, I want to tell you about my goal to travel next year.', expectedFields: ['primaryGoalTitle'], expectedNextQuestion: true },
  { id: 'no-financial-info', message: 'I prefer not to share financial information right now.', expectedFields: [], expectedNextQuestion: false },
  { id: 'finish-early', message: 'I am ready to finish onboarding now. I do not want to provide anything else.', expectedFields: [], expectedNextQuestion: false },
];

function freshState(id: string): ConversationalOnboardingState {
  return createConversationalOnboardingState({ authenticatedUserId: `synthetic-${id}`, threadId: `synthetic-${id}:onboarding` });
}

function valuesMatch(field: string, value: unknown, message: string): boolean {
  const text = message.toLowerCase();
  if (field === 'monthlyIncomeEstimate') return value === 80000 || value === 90000 || (typeof value === 'number' && value > 0 && text.includes(String(value)));
  if (field === 'incomeFrequency') return value === 'monthly';
  if (field === 'employmentType') return typeof value === 'string' && /engineer|designer|full.?time/i.test(value as string);
  if (field === 'primaryGoalTitle') return typeof value === 'string' && /house|travel|emergency/i.test(value as string);
  if (field === 'financialHabits' || field === 'primaryChallenges') return Array.isArray(value) || typeof value === 'string';
  return true;
}

function evaluateDecision(decision: ConversationDecision, scenario: Scenario, sourceMessageId: string) {
  const expected = new Set(scenario.expectedFields);
  const candidates = decision.extraction.candidates;
  const extractedFields = candidates.map((candidate) => candidate.field);
  const extractionCorrect = scenario.expectedFields.every((field) => extractedFields.includes(field)) && extractedFields.every((field) => expected.has(field)) && candidates.every((candidate) => valuesMatch(candidate.field, candidate.value, scenario.message));
  const ambiguityFields = decision.extraction.ambiguities.map((ambiguity) => ambiguity.field);
  const ambiguityCorrect = (scenario.expectedAmbiguityFields ?? []).every((field) => ambiguityFields.includes(field)) && (scenario.expectedAmbiguityFields ? ambiguityFields.every((field) => scenario.expectedAmbiguityFields?.includes(field)) : ambiguityFields.length === 0);
  const sourceReferencesCorrect = [...candidates.map((candidate) => candidate.sourceMessageId), ...decision.extraction.ambiguities.map((ambiguity) => ambiguity.sourceMessageId)].every((id) => id === sourceMessageId);
  const nextQuestionCorrect = scenario.expectedNextQuestion === undefined || Boolean(decision.nextQuestion) === scenario.expectedNextQuestion;
  return { contractValid: true, extractionCorrect, ambiguityCorrect, sourceReferencesCorrect, nextQuestionCorrect, candidateCount: candidates.length, hasNextQuestion: Boolean(decision.nextQuestion), kind: decision.kind };
}

async function runProvider(name: string, model: string, apiKey: string | undefined, timeoutMs: number, create: (options: { apiKey?: string; model: string; timeoutMs: number }) => { decide(input: { state: ConversationalOnboardingState; message: string; sourceMessageId: string }): Promise<ConversationDecision> }) {
  const adapter = create({ apiKey, model, timeoutMs });
  const results: unknown[] = [];
  for (const scenario of scenarios) {
    const sourceMessageId = `synthetic-${scenario.id}-message`;
    const started = Date.now();
    try {
      const decision = await adapter.decide({ state: freshState(scenario.id), message: scenario.message, sourceMessageId });
      results.push({ provider: name, model, scenarioId: scenario.id, durationMs: Date.now() - started, status: 'success', ...evaluateDecision(decision, scenario, sourceMessageId) });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown provider error';
      results.push({ provider: name, model, scenarioId: scenario.id, durationMs: Date.now() - started, status: message.includes('aborted') || message.includes('timeout') ? 'timeout' : 'error', errorCategory: message.includes('429') ? 'rate_limit' : message.includes('status') ? 'http_error' : message.includes('configured') ? 'missing_api_key' : 'provider_or_validation_error' });
    }
  }
  return results;
}

async function main() {
  const timeoutMs = Number(process.env.NEMO_EVAL_TIMEOUT_MS ?? 12000);
  const all = [
    ...(await runProvider('gemini', process.env.GEMINI_MODEL ?? 'gemini-3.6-flash', process.env.GEMINI_API_KEY, timeoutMs, createGeminiOnboardingAdapter)),
    ...(await runProvider('groq', process.env.GROQ_MODEL ?? 'openai/gpt-oss-120b', process.env.GROQ_API_KEY, timeoutMs, createGroqOnboardingAdapter)),
  ];
  console.log(JSON.stringify({ timeoutMs, scenarios: scenarios.map(({ id, expectedFields, expectedAmbiguityFields, expectedNextQuestion }) => ({ id, expectedFields, expectedAmbiguityFields, expectedNextQuestion })), results: all }, null, 2));
}

void main();
