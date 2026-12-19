import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateMonthlyCashFlow } from '../src/services/finance/financeEngine';

test('simulateMonthlyCashFlow computes accurate month-by-month trajectory', () => {
  const res = simulateMonthlyCashFlow({
    openingCash: 10000,
    monthlyIncome: 5000,
    monthlyExpenses: 3000,
    monthlySavings: 1000,
    months: 3,
  });
  assert.equal(res.status, 'projected');
  assert.equal(res.isEstimate, true);
  assert.equal(res.hasProjectedShortfall, false);
  assert.equal(res.months.length, 3);
  assert.deepEqual(
    res.months.map((r) => r.closingCash),
    [11000, 12000, 13000],
  );
  // Savings reduces liquid cash without increasing consumption expenses
  assert.equal(res.months[0].expenses, 3000);
  assert.equal(res.months[0].savings, 1000);
  assert.equal(res.months[0].netCashMovement, 1000);
});

test('simulateMonthlyCashFlow applies one-time expense to exactly one month and detects shortfall', () => {
  const res = simulateMonthlyCashFlow({
    openingCash: 5000,
    monthlyIncome: 4000,
    monthlyExpenses: 3500,
    months: 3,
    oneTimeExpense: { month: 2, amount: 7000 },
  });
  assert.equal(res.status, 'projected');
  assert.equal(res.months[0].oneTimeAdjustment, 0);
  assert.equal(res.months[1].oneTimeAdjustment, 7000);
  assert.equal(res.months[2].oneTimeAdjustment, 0);
  assert.equal(res.hasProjectedShortfall, true);
  assert.equal(res.firstShortfallMonth, 2);
  assert.equal(res.months[1].isShortfall, true);
  assert.equal(res.months[1].closingCash, -1000);
});

test('simulateMonthlyCashFlow applies income interruption for specified duration only', () => {
  const res = simulateMonthlyCashFlow({
    openingCash: 10000,
    monthlyIncome: 5000,
    monthlyExpenses: 4000,
    months: 4,
    incomeOverride: { amount: 0, durationMonths: 2 },
  });
  assert.equal(res.status, 'projected');
  assert.deepEqual(
    res.months.map((r) => r.income),
    [0, 0, 5000, 5000],
  );
  assert.deepEqual(
    res.months.map((r) => r.closingCash),
    [6000, 2000, 3000, 4000],
  );
});

test('simulateMonthlyCashFlow handles insufficient baseline, invalid inputs, rounding, and non-mutation', () => {
  assert.equal(
    simulateMonthlyCashFlow({
      openingCash: null,
      monthlyIncome: 5000,
      monthlyExpenses: 3000,
      months: 3,
    }).status,
    'insufficient_baseline',
  );
  assert.equal(
    simulateMonthlyCashFlow({
      openingCash: 1000,
      monthlyIncome: 5000,
      monthlyExpenses: 3000,
      months: 25,
    }).status,
    'invalid_input',
  );
  assert.equal(
    simulateMonthlyCashFlow({
      openingCash: 1000,
      monthlyIncome: -10,
      monthlyExpenses: 3000,
      months: 3,
    }).status,
    'invalid_input',
  );

  const input = {
    openingCash: 100.1,
    monthlyIncome: 50.25,
    monthlyExpenses: 20.1,
    months: 2,
  };
  const snapshot = { ...input };
  const res = simulateMonthlyCashFlow(input);
  assert.equal(res.status, 'projected');
  assert.equal(res.months[0].netCashMovement, 30.15);
  assert.equal(res.months[1].closingCash, 160.4);
  assert.deepEqual(input, snapshot);
});
