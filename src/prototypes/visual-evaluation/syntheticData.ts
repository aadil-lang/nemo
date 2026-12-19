/**
 * Demonstration-only synthetic dataset for 2.9.4 Visual Technology Evaluation.
 * Never enters production financial state or NemoStoreContext.
 */
export const DEMO_FINANCIAL_OVERVIEW = {
  isDemonstrationData: true as const,
  verifiedAvailableCashMinor: 4250000, // ₹42,500.00
  recordedIncomeMinor: 6500000, // ₹65,000.00
  projectedIncomeMinor: 6500000,
  spendingMinor: 3180000, // ₹31,800.00
  savingsMinor: 1500000, // ₹15,000.00
  flowSegments: [
    { id: 'income', label: 'Recorded Income', amountMinor: 6500000, sampleNote: 'Monthly Salary (Verified)' },
    { id: 'expenses', label: 'Expenses', amountMinor: 3180000, sampleNote: 'Groceries, Utilities, Dining' },
    { id: 'savings', label: 'Savings', amountMinor: 1500000, sampleNote: 'Emergency Fund Transfer (Excluded from expenses)' },
  ],
  categories: [
    { id: 'food', label: 'Food & Dining', amountMinor: 1240000, budgetMinor: 1500000 },
    { id: 'housing', label: 'Utilities & Bills', amountMinor: 1120000, budgetMinor: 1200000 },
    { id: 'transport', label: 'Transport', amountMinor: 820000, budgetMinor: 1000000 },
  ],
  goal: {
    title: 'Emergency Fund (Demo)',
    currentMinor: 4500000,
    targetMinor: 10000000,
    estimatedCompletion: 'Oct 2027 (Estimated)',
  },
};
