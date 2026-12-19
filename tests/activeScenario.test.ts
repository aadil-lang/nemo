import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScenarioContextPayload,
  buildScenarioConversationContext,
  createCareerBreakScenario,
  deriveActiveScenarioResult,
  parseConversationalScenarioProposal,
  updateActiveScenarioAssumptions,
  validateScenarioProposal,
} from '../src/services/finance/activeScenario';

test('createCareerBreakScenario initializes version 1 with explicit incomeOverride', () => {
  const s = createCareerBreakScenario({
    scenarioId: 'sc-1',
    userId: 'user-1',
    originatingTab: 'Nemo',
    currency: 'INR',
    openingCash: 50000,
    monthlyIncome: 60000,
    monthlyExpenses: 30000,
    monthlySavings: 10000,
    breakMonths: 3,
    projectionMonths: 12,
    nowIso: '2026-12-19T00:00:00Z',
  });
  assert.equal(s.version, 1);
  assert.equal(s.assumptions.incomeOverride?.durationMonths, 3);
  assert.equal(s.assumptions.incomeOverride?.amount, 0);
  const res = deriveActiveScenarioResult(s);
  assert.equal(res.status, 'projected');
  assert.equal(res.months[0].income, 0);
  assert.equal(res.months[3].income, 60000);
});

test('updateActiveScenarioAssumptions increments version, rejects stale and invalid updates', () => {
  const s = createCareerBreakScenario({
    scenarioId: 'sc-1',
    userId: 'user-1',
    originatingTab: 'Nemo',
    currency: 'INR',
    openingCash: 50000,
    monthlyIncome: 60000,
    monthlyExpenses: 30000,
  });

  const ok = updateActiveScenarioAssumptions(s, 1, { monthlyExpenses: 25000 });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.next.version, 2);
    assert.equal(ok.next.assumptions.monthlyExpenses, 25000);
    // Original state unchanged
    assert.equal(s.version, 1);
    assert.equal(s.assumptions.monthlyExpenses, 30000);
  }

  const stale = updateActiveScenarioAssumptions(ok.ok ? ok.next : s, 1, { monthlyExpenses: 10000 });
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.reason, 'stale_version');

  const invalid = updateActiveScenarioAssumptions(ok.ok ? ok.next : s, 2, { months: 30 });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.reason, 'invalid_assumption');
});

test('parseConversationalScenarioProposal returns reviewable patch without mutating state', () => {
  const s = createCareerBreakScenario({
    scenarioId: 'sc-1',
    userId: 'user-1',
    originatingTab: 'Nemo',
    currency: 'INR',
    openingCash: 50000,
    monthlyIncome: 60000,
    monthlyExpenses: 30000,
  });

  const p = parseConversationalScenarioProposal('What about a 4 month break?', s);
  assert.ok(p);
  assert.equal(p?.baseVersion, 1);
  assert.equal(p?.patch.incomeOverride?.durationMonths, 4);
  assert.equal(s.assumptions.incomeOverride?.durationMonths, 3);

  const res = deriveActiveScenarioResult(s);
  const ctx = buildScenarioConversationContext(s, res);
  assert.ok(ctx.includes('sc-1'));
  assert.ok(ctx.includes('v1'));

  const payload = buildScenarioContextPayload(s, res);
  assert.equal(payload.scenarioId, 'sc-1');
  assert.equal(payload.version, 1);

  assert.equal(
    validateScenarioProposal(
      {
        proposalId: 'prop-1',
        scenarioId: 'other',
        baseVersion: 1,
        label: 'Bad scenario',
        patch: { monthlyExpenses: 10000 },
        explanation: 'Mismatch',
      },
      s,
    ).ok,
    false,
  );
  assert.equal(
    validateScenarioProposal(
      {
        proposalId: 'prop-2',
        scenarioId: 'sc-1',
        baseVersion: 99,
        label: 'Stale',
        patch: { monthlyExpenses: 10000 },
        explanation: 'Stale version',
      },
      s,
    ).ok,
    false,
  );
  assert.equal(
    validateScenarioProposal(
      {
        proposalId: 'prop-3',
        scenarioId: 'sc-1',
        baseVersion: 1,
        label: 'Valid',
        patch: { monthlyExpenses: 22000 },
        explanation: 'Lower expenses',
      },
      s,
    ).ok,
    true,
  );
});
