import { buildOnboardingPrompt, ONBOARDING_RESPONSE_SCHEMA, parseOnboardingDecision, type OnboardingProvider } from './geminiOnboarding';
import type { ConversationalOnboardingState } from '../../../src/services/onboarding/conversationalOnboardingContracts';

export interface GroqOnboardingAdapter extends OnboardingProvider {}

export function createGroqOnboardingAdapter(options: { apiKey?: string; model: string; timeoutMs: number }): GroqOnboardingAdapter {
  return {
    async decide(input: { state: ConversationalOnboardingState; message: string; sourceMessageId: string }) {
      if (!options.apiKey) throw new Error('Groq onboarding provider is not configured.');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs);
      try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${options.apiKey}` },
          signal: controller.signal,
          body: JSON.stringify({
            model: options.model,
            messages: [{ role: 'user', content: buildOnboardingPrompt(input) }],
            response_format: { type: 'json_schema', json_schema: { name: 'nemo_conversation_decision', strict: false, schema: ONBOARDING_RESPONSE_SCHEMA } },
            temperature: 0.2,
            max_tokens: 2048,
          }),
        });
        if (!response.ok) throw new Error(`Groq onboarding request failed with status ${response.status}.`);
        const body = await response.json() as { choices?: Array<{ message?: { content?: string | null } }> };
        const text = body.choices?.[0]?.message?.content?.trim();
        if (!text) throw new Error('Groq returned an empty onboarding response.');
        try {
          return parseOnboardingDecision(JSON.parse(text), input.sourceMessageId, 'Groq');
        } catch (error) {
          if (error instanceof Error && error.message.startsWith('Groq returned')) throw error;
          throw new Error('Groq returned malformed onboarding JSON.');
        }
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
