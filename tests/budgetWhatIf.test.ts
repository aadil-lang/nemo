import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCurrencyInput,
  simulateCategoryBudget,
} from '../src/services/finance/financeEngine';

test('parseCurrencyInput supports commas and decimals while rejecting invalid inputs', () => {
  assert.equal(parseCurrencyInput('1,500.50'), 1500.5);
  assert.equal(parseCurrencyInput('  0  '), 0);
  assert.equal(parseCurrencyInput(''), null);
  assert.equal(parseCurrencyInput('   '), null);
  assert.equal(parseCurrencyInput('1e3'), null);
  assert.equal(parseCurrencyInput('-500'), null);
  assert.equal(parseCurrencyInput('abc'), null);
});

test('simulateCategoryBudget handles increase, decrease, equal, and over-budget spending', () => {
  const input = { currentLimit: 5000, hypotheticalLimit: 7000, spent: 4000, overallBudgetLimit: 25000 };
  const snapshot = { ...input };

  const inc = simulateCategoryBudget(input);
  assert.equal(inc.status, 'projected');
  assert.equal(inc.doesChangeAvailableCash, false);
  assert.equal(inc.limitDelta, 2000);
  assert.equal(inc.hypotheticalRemaining, 3000);
  assert.equal(inc.overallBudgetLimit, 25000);
  assert.deepEqual(input, snapshot);

  const dec = simulateCategoryBudget({ currentLimit: 5000, hypotheticalLimit: 3000, spent: 4000 });
  assert.equal(dec.limitDelta, -2000);
  assert.equal(dec.hypotheticalRemaining, -1000);

  const exact = simulateCategoryBudget({ currentLimit: 5000, hypotheticalLimit: 4000, spent: 4000 });
  assert.equal(exact.hypotheticalRemaining, 0);
  assert.equal(exact.utilizationPct, 100);
});

test('simulateCategoryBudget handles zero budget, invalid/negative input, and minor-unit rounding', () => {
  const zero = simulateCategoryBudget({ currentLimit: 2000, hypotheticalLimit: 0, spent: 500 });
  assert.equal(zero.status, 'zero_budget');
  assert.equal(zero.utilizationPct, null);
  assert.equal(zero.hypotheticalRemaining, -500);

  assert.equal(
    simulateCategoryBudget({ currentLimit: 2000, hypotheticalLimit: -10, spent: 500 }).status,
    'invalid_input',
  );
  assert.equal(
    simulateCategoryBudget({ currentLimit: 2000, hypotheticalLimit: Number.NaN, spent: 500 }).status,
    'invalid_input',
  );

  const dec = simulateCategoryBudget({ currentLimit: 100.01, hypotheticalLimit: 100.5, spent: 50.25 });
  assert.equal(dec.limitDelta, 0.49);
  assert.equal(dec.hypotheticalRemaining, 50.25);
});
