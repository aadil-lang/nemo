import crypto from 'node:crypto';
import type {
  ScenarioContextPayload,
  ScenarioProposalPayload,
} from '../../../src/services/ai/agentContracts';

export interface ScenarioLlmReply {
  replyText: string;
  scenarioProposal?: ScenarioProposalPayload;
}

export interface ScenarioLlmAdapter {
  respond(input: {
    message: string;
    scenarioContext: ScenarioContextPayload;
  }): Promise<ScenarioLlmReply>;
}

const ALLOWED_PATCH_KEYS = new Set([
  'openingCash',
  'monthlyIncome',
  'monthlyExpenses',
  'monthlySavings',
  'months',
  'incomeOverride',
  'oneTimeExpense',
]);

export const SCENARIO_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    replyText: { type: 'string' },
    proposal: {
      type: ['object', 'null'],
      properties: {
        label: { type: 'string' },
        explanation: { type: 'string' },
        patch: {
          type: 'object',
          properties: {
            openingCash: { type: ['number', 'null'] },
            monthlyIncome: { type: ['number', 'null'] },
            monthlyExpenses: { type: ['number', 'null'] },
            monthlySavings: { type: 'number' },
            months: { type: 'integer' },
            incomeOverride: {
              type: ['object', 'null'],
              properties: {
                amount: { type: 'number' },
                durationMonths: { type: 'integer' },
              },
              required: ['amount', 'durationMonths'],
            },
            oneTimeExpense: {
              type: ['object', 'null'],
              properties: {
                month: { type: 'integer' },
                amount: { type: 'number' },
              },
              required: ['month', 'amount'],
            },
          },
        },
      },
      required: ['label', 'explanation', 'patch'],
    },
  },
  required: ['replyText'],
} as const;

export function buildScenarioPrompt(input: {
  message: string;
  scenarioContext: ScenarioContextPayload;
}): string {
  const sc = input.scenarioContext;
  return [
    'You are Nemo, a calm, warm, nonjudgmental personal finance companion helping the user explore a hypothetical Career Break / Income Interruption simulation.',
    'Rules:',
    '1. Ground every number strictly in the supplied deterministic simulation JSON. Never invent or calculate authoritative balances, shortfalls, or projections yourself.',
    '2. Clearly distinguish verified balances, user-entered assumptions, and projected scenario estimates.',
    '3. If the user asks a question, answer clearly and set "proposal" to null.',
    '4. If the user requests an assumption change (including natural language like "six months off" or relative changes like "reduce expenses by 5000" or "extend break by 2 months"), compute the proposed patch relative to the LATEST assumptions below and return it in "proposal" for explicit user confirmation.',
    '5. Only use allowed patch keys: openingCash, monthlyIncome, monthlyExpenses, monthlySavings, months (1-24), incomeOverride ({amount, durationMonths} or null), oneTimeExpense ({month, amount} or null).',
    '6. Return JSON matching {"replyText": string, "proposal": null | {"label": string, "explanation": string, "patch": {...}}}.',
    '',
    `Current simulation context (v${sc.version}, id=${sc.scenarioId}):`,
    JSON.stringify(sc),
    '',
    `User message: ${input.message}`,
  ].join('\n');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function parseScenarioLlmOutput(
  raw: unknown,
  sc: ScenarioContextPayload,
  providerLabel: string,
): ScenarioLlmReply {
  const obj = asRecord(raw);
  if (!obj || typeof obj.replyText !== 'string' || obj.replyText.trim().length === 0) {
    throw new Error(`${providerLabel} returned an invalid scenario response.`);
  }
  const replyText = obj.replyText.trim().slice(0, 1200);

  if (obj.proposal === undefined || obj.proposal === null) {
    return { replyText };
  }

  const prop = asRecord(obj.proposal);
  const patch = asRecord(prop?.patch);
  if (
    !prop ||
    !patch ||
    typeof prop.label !== 'string' ||
    !prop.label.trim() ||
    typeof prop.explanation !== 'string' ||
    !prop.explanation.trim()
  ) {
    throw new Error(`${providerLabel} returned an invalid scenario proposal.`);
  }

  for (const key of Object.keys(patch)) {
    if (!ALLOWED_PATCH_KEYS.has(key)) {
      throw new Error(`${providerLabel} proposed unsupported scenario field: ${key}.`);
    }
  }

  const cleanPatch: ScenarioProposalPayload['patch'] = {};
  if ('openingCash' in patch) {
    if (patch.openingCash !== null && (typeof patch.openingCash !== 'number' || !Number.isFinite(patch.openingCash))) {
      throw new Error(`${providerLabel} proposed invalid openingCash.`);
    }
    cleanPatch.openingCash = patch.openingCash as number | null;
  }
  if ('monthlyIncome' in patch) {
    if (patch.monthlyIncome !== null && (typeof patch.monthlyIncome !== 'number' || !Number.isFinite(patch.monthlyIncome) || patch.monthlyIncome < 0)) {
      throw new Error(`${providerLabel} proposed invalid monthlyIncome.`);
    }
    cleanPatch.monthlyIncome = patch.monthlyIncome as number | null;
  }
  if ('monthlyExpenses' in patch) {
    if (patch.monthlyExpenses !== null && (typeof patch.monthlyExpenses !== 'number' || !Number.isFinite(patch.monthlyExpenses) || patch.monthlyExpenses < 0)) {
      throw new Error(`${providerLabel} proposed invalid monthlyExpenses.`);
    }
    cleanPatch.monthlyExpenses = patch.monthlyExpenses as number | null;
  }
  if ('monthlySavings' in patch) {
    if (typeof patch.monthlySavings !== 'number' || !Number.isFinite(patch.monthlySavings) || patch.monthlySavings < 0) {
      throw new Error(`${providerLabel} proposed invalid monthlySavings.`);
    }
    cleanPatch.monthlySavings = patch.monthlySavings;
  }

  const nextMonths =
    'months' in patch ? patch.months : sc.assumptions.months;
  if (typeof nextMonths !== 'number' || !Number.isInteger(nextMonths) || nextMonths < 1 || nextMonths > 24) {
    throw new Error(`${providerLabel} proposed invalid months.`);
  }
  if ('months' in patch) {
    cleanPatch.months = nextMonths;
  }

  if ('incomeOverride' in patch) {
    if (patch.incomeOverride === null) {
      cleanPatch.incomeOverride = null;
    } else {
      const ov = asRecord(patch.incomeOverride);
      if (
        !ov ||
        typeof ov.amount !== 'number' ||
        !Number.isFinite(ov.amount) ||
        ov.amount < 0 ||
        typeof ov.durationMonths !== 'number' ||
        !Number.isInteger(ov.durationMonths) ||
        ov.durationMonths < 1 ||
        ov.durationMonths > nextMonths
      ) {
        throw new Error(`${providerLabel} proposed invalid incomeOverride.`);
      }
      cleanPatch.incomeOverride = {
        amount: ov.amount,
        durationMonths: ov.durationMonths,
      };
    }
  }

  if ('oneTimeExpense' in patch) {
    if (patch.oneTimeExpense === null) {
      cleanPatch.oneTimeExpense = null;
    } else {
      const ot = asRecord(patch.oneTimeExpense);
      if (
        !ot ||
        typeof ot.amount !== 'number' ||
        !Number.isFinite(ot.amount) ||
        ot.amount < 0 ||
        typeof ot.month !== 'number' ||
        !Number.isInteger(ot.month) ||
        ot.month < 1 ||
        ot.month > nextMonths
      ) {
        throw new Error(`${providerLabel} proposed invalid oneTimeExpense.`);
      }
      cleanPatch.oneTimeExpense = {
        month: ot.month,
        amount: ot.amount,
      };
    }
  }

  return {
    replyText,
    scenarioProposal: {
      proposalId: crypto.randomUUID(),
      scenarioId: sc.scenarioId,
      baseVersion: sc.version,
      label: prop.label.trim().slice(0, 160),
      explanation: prop.explanation.trim().slice(0, 320),
      patch: cleanPatch,
    },
  };
}

export function createGroqScenarioAdapter(options: {
  apiKey?: string;
  model: string;
  timeoutMs: number;
}): ScenarioLlmAdapter {
  return {
    async respond(input) {
      if (!options.apiKey) throw new Error('Groq scenario provider is not configured.');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs);
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${options.apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: options.model,
            messages: [{ role: 'user', content: buildScenarioPrompt(input) }],
            response_format: {
              type: 'json_schema',
              json_schema: {
                name: 'nemo_scenario_reply',
                strict: false,
                schema: SCENARIO_RESPONSE_SCHEMA,
              },
            },
            temperature: 0.2,
            max_tokens: 1024,
          }),
        });
        if (!res.ok) throw new Error(`Groq scenario request failed with status ${res.status}.`);
        const body = (await res.json()) as {
          choices?: Array<{ message?: { content?: string | null } }>;
        };
        const text = body.choices?.[0]?.message?.content?.trim();
        if (!text) throw new Error('Groq returned an empty scenario response.');
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new Error('Groq returned malformed scenario JSON.');
        }
        return parseScenarioLlmOutput(parsed, input.scenarioContext, 'Groq');
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function createGeminiScenarioAdapter(options: {
  apiKey?: string;
  model: string;
  timeoutMs: number;
}): ScenarioLlmAdapter {
  return {
    async respond(input) {
      if (!options.apiKey) throw new Error('Gemini scenario provider is not configured.');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs);
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent?key=${encodeURIComponent(options.apiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: buildScenarioPrompt(input) }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json',
            },
          }),
        });
        if (!res.ok) throw new Error(`Gemini scenario request failed with status ${res.status}.`);
        const body = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = body.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!text) throw new Error('Gemini returned an empty scenario response.');
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new Error('Gemini returned malformed scenario JSON.');
        }
        return parseScenarioLlmOutput(parsed, input.scenarioContext, 'Gemini');
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
