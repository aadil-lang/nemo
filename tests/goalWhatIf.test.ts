import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateGoalContribution } from '../src/services/finance/financeEngine';
import type { SavingsGoal } from '../src/types/domain';

function makeGoal(overrides: Partial<SavingsGoal> = {}): SavingsGoal {
  return {
    id: 'goal-1',
    userId: 'user-1',
    title: 'Emergency Fund',
    targetAmount: 10000,
    currentAmount: 4000,
    targetDate: '2027-06-01',
    currency: 'INR',
    provenance: 'user_entered',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

test('simulateGoalContribution handles zero, below-baseline, and above-baseline contributions', () => {
  const goal = makeGoal();
  const zero = simulateGoalContribution(goal, 0, { baselineMonthlyContribution: 1000 });
  assert.equal(zero.status, 'zero_contribution');
  assert.equal(zero.estimatedMonthsToComplete, null);
  assert.equal(zero.isEstimate, true);

  const below = simulateGoalContribution(goal, 500, { baselineMonthlyContribution: 1000 });
  assert.equal(below.status, 'projected');
  assert.equal(below.estimatedMonthsToComplete, 12);
  assert.equal(below.baselineMonthsToComplete, 6);
  assert.equal(below.monthDeltaVsBaseline, 6);

  const above = simulateGoalContribution(goal, 2000, { baselineMonthlyContribution: 1000 });
  assert.equal(above.status, 'projected');
  assert.equal(above.estimatedMonthsToComplete, 3);
  assert.equal(above.monthDeltaVsBaseline, -3);
});

test('simulateGoalContribution handles already completed goals (equal and greater than target)', () => {
  const exact = makeGoal({ currentAmount: 10000, targetAmount: 10000 });
  const r1 = simulateGoalContribution(exact, 1000, { baselineMonthlyContribution: 1000 });
  assert.equal(r1.status, 'already_achieved');
  assert.equal(r1.remainingAmount, 0);
  assert.equal(r1.estimatedMonthsToComplete, 0);

  const over = makeGoal({ currentAmount: 12000, targetAmount: 10000 });
  const r2 = simulateGoalContribution(over, 500);
  assert.equal(r2.status, 'already_achieved');
  assert.equal(r2.remainingAmount, 0);
  assert.equal(r2.baselineMonthlyContribution, null);
});

test('simulateGoalContribution handles missing baseline, invalid, negative, and overflow values', () => {
  const goal = makeGoal();
  const noBase = simulateGoalContribution(goal, 1000);
  assert.equal(noBase.baselineMonthlyContribution, null);
  assert.equal(noBase.monthDeltaVsBaseline, null);

  assert.equal(simulateGoalContribution(goal, -100).status, 'invalid_input');
  assert.equal(simulateGoalContribution(goal, Number.NaN).status, 'invalid_input');
  assert.equal(simulateGoalContribution(goal, Number.POSITIVE_INFINITY).status, 'invalid_input');

  const tinyMonthly = simulateGoalContribution(makeGoal({ targetAmount: 100000, currentAmount: 0 }), 1);
  assert.equal(tinyMonthly.status, 'overflow');
});

test('simulateGoalContribution rounds up with minor-unit arithmetic and does not mutate goal', () => {
  const goal = makeGoal({ targetAmount: 100.01, currentAmount: 0 });
  const snapshot = { ...goal };
  const res = simulateGoalContribution(goal, 50);
  assert.equal(res.status, 'projected');
  assert.equal(res.estimatedMonthsToComplete, 3);
  assert.deepEqual(goal, snapshot);
});
