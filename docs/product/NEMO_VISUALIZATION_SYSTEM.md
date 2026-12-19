# Nemo — Visualization System

**Calculation Ownership:** All figures MUST come from `src/services/finance/financeEngine.ts` and `src/services/finance/money.ts` (integer minor units). LLMs never compute authoritative numbers.

---

## Visualization Specifications

| Visualization | User Question Answered | Source Data | Interaction & Drill-Down | Empty / Incomplete State | Actual vs. Estimated |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Money Flow** | Where did my money come from and go this period? | `computeMonthlyIncomeMetrics`, `computePeriodExpenseMetricsMinor`, `savingsContributions` | Tap flow segment → filtered **Activity** list. | Explicit "No recorded transactions yet" with quick-add CTA. | Separates `recorded` income from `expected` income. |
| **2. Financial Position** | How much cash do I actually have vs. owe? | `computeActualVerifiedBalance`, `computeCreditCardLiability` | Tap account → **Plan → Accounts & Income**. | "No verified account balance" (never fabricates ₹0 as verified). | Strictly `verified` / `user_entered` balances. |
| **3. Spending Patterns** | Which categories drive my spending? | `computeCategorySpendingBreakdown`, `BudgetRingChart` | Tap category bar → **Activity** filtered by category. | Shows configured budget or empty-state prompt. | Actual recorded net spending (after refunds). |
| **4. Future Simulator** | What happens if I change a budget or goal? *(Future P2)* | Deterministic projection over `financeEngine.ts` | Sliders/toggles → live deterministic delta + "Ask Nemo" handoff. | Disabled/explained when baseline income/expenses are missing. | Explicitly badged **Projected / Simulated**. |
| **5. Goal Progress** | How close am I to my savings goals? | `computeSavingsGoalProgress`, `savingsGoals` | Tap goal → contribute or edit in **Plan → Goals**. | "Create your first goal" empty state. | Current balance = actual; completion date = estimated. |
| **6. Money Timeline** | What happened, and what is expected next? | `Activity` date-grouped transactions + `incomeSources` | Tap row → `TransactionDetailModal`. | Chronological empty state. | Past = actual (`occurredAt`/`postedAt`); upcoming = expected. |

**Accessibility:** Every SVG chart (`BudgetRingChart`, future flow/timeline charts) must expose a concise textual summary (`accessibilityLabel`) for screen readers.
