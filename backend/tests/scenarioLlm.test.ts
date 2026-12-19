import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScenarioPrompt,
  parseScenarioLlmOutput,
} from '../src/agent/scenarioLlm';
import type { ScenarioContextPayload } from '../../src/services/ai/agentContracts';

const baseScenario: ScenarioContextPayload = {
  scenarioId: 'sc-1',
  scenarioType: 'cash_flow',
  version: 2,
  assumptions: {
    openingCash: 100000,
    monthlyIncome: 60000,
    monthlyExpenses: 30000,
    monthlySavings: 5000,
    months: 12,
    currency: 'INR',
    incomeOverride: { amount: 0, durationMonths: 3 },
    oneTimeExpense: null,
  },
  resultSummary: {
    status: 'projected',
    endingCash: 175000,
    hasProjectedShortfall: false,
    firstShortfallMonth: null,
    disclosure: 'Projected scenario estimate.',
  },
};

test('parseScenarioLlmOutput accepts valid reply and valid structured proposal', () => {
  const replyOnly = parseScenarioLlmOutput(
    { replyText: 'Your projected cash stays positive over 12 months.', proposal: null },
    baseScenario,
    'Groq',
  );
  assert.equal(replyOnly.replyText, 'Your projected cash stays positive over 12 months.');
  assert.equal(replyOnly.scenarioProposal, undefined);

  const withProposal = parseScenarioLlmOutput(
    {
      replyText: 'Reducing expenses by ₹5,000 sets monthly expenses to ₹25,000.',
      proposal: {
        label: 'Reduce monthly expenses to ₹25,000',
        explanation: 'Based on your current ₹30,000 expense assumption.',
        patch: { monthlyExpenses: 25000 },
      },
    },
    baseScenario,
    'Groq',
  );
  assert.equal(withProposal.scenarioProposal?.scenarioId, 'sc-1');
  assert.equal(withProposal.scenarioProposal?.baseVersion, 2);
  assert.equal(withProposal.scenarioProposal?.patch.monthlyExpenses, 25000);
});

test('parseScenarioLlmOutput rejects malformed output, unsupported fields, and out-of-range values', () => {
  assert.throws(() => parseScenarioLlmOutput({}, baseScenario, 'Groq'));
  assert.throws(() =>
    parseScenarioLlmOutput(
      {
        replyText: 'ok',
        proposal: {
          label: 'Bad',
          explanation: 'Unsupported',
          patch: { hackedField: 123 },
        },
      },
      baseScenario,
      'Groq',
    ),
  );
  assert.throws(() =>
    parseScenarioLlmOutput(
      {
        replyText: 'ok',
        proposal: {
          label: 'Bad months',
          explanation: 'Out of range',
          patch: { months: 36 },
        },
      },
      baseScenario,
      'Groq',
    ),
  );
  assert.throws(() =>
    parseScenarioLlmOutput(
      {
        replyText: 'ok',
        proposal: {
          label: 'Negative expense',
          explanation: 'Invalid',
          patch: { monthlyExpenses: -100 },
        },
      },
      baseScenario,
      'Groq',
    ),
  );
});

test('buildScenarioPrompt includes latest scenario version and grounding instructions', () => {
  const prompt = buildScenarioPrompt({
    message: 'What if I reduce expenses by 5000?',
    scenarioContext: baseScenario,
  });
  assert.ok(prompt.includes('v2'));
  assert.ok(prompt.includes('sc-1'));
  assert.ok(prompt.includes('Never invent or calculate authoritative balances'));
});
