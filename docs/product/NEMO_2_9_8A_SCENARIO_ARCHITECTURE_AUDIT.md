# Nemo 2.9.8A — Financial Scenario Architecture Audit

**Date:** 2026-12-19  
**Audit Type:** Read-only architecture and implementation audit (no application code, tests, dependencies, or schemas modified).  
**Primary Files Inspected:** `src/services/finance/financeEngine.ts` (lines 686–904), `src/screens/PlanScreen.tsx`, `tests/goalWhatIf.test.ts`.

---

## 1. Executive Verdict

**Verdict: Solid First Scenario; Defer Generic Framework Until Scenario #2**

`simulateGoalContribution` is mathematically deterministic, minor-unit safe, overflow-guarded, and strictly read-only. However, because only **one** scenario exists today, introducing a generic scenario framework now would be premature. The right move is to address two small input/provenance nuances when adding the next concrete scenario (e.g., budget adjustment or affordability).

---

## 2. 2.9.7C Correctness Findings

- **Pass — Minor-unit arithmetic & safety bounds:** Uses `toMinorUnits` / `fromMinorUnits`, `Number.isFinite`, `Number.isSafeInteger`, and `MAX_SIMULATION_MONTHS = 1200`.
- **Pass — Read-only guarantee:** Never mutates `SavingsGoal` or triggers persistence/transactions (verified in `tests/goalWhatIf.test.ts`).
- **Pass — Explicit disclosure:** Discloses `0% interest/returns assumed · Equal monthly contributions` and marks `isEstimate: true`.
- **Minor Nuance — UI numeric parsing (`PlanScreen.tsx`):** `Number(whatIfMonthlyInput.trim())` rejects comma-separated values (e.g., `"1,000"`) and accepts scientific notation (`"1e3"`).
- **Minor Nuance — Baseline provenance:** `baselineMonthlyContribution` is currently `p.requiredMonthlyContribution` (derived from `targetDate`, i.e. *target pace*), not the user's *observed historical savings rate*. The UI labels it honestly as `"target pace"`.

---

## 3. Reusable Scenario Concepts Classification

| Concept | Classification | Rationale |
| :--- | :--- | :--- |
| **Scenario input & identity** | Premature or unnecessary | Only `goal_contribution` exists; plain typed parameters are clearer. |
| **Baseline & hypothetical values** | Reusable with minor changes | Add an explicit `baselineKind: 'target_pace' \| 'observed' \| 'user_entered' \| 'none'` when a second scenario lands. |
| **Deterministic calculation results** | Reusable with minor changes | `status`, `isEstimate: true`, `disclosure` form a clean minimal pattern. |
| **Assumptions & limitations** | Already implemented | Returned explicitly as `disclosure` string. |
| **Input provenance & verification** | Reusable with minor changes | Align with existing `DataProvenance` type in `src/types/domain.ts`. |
| **Validation errors & unsupported states** | Already implemented | Explicit union `GoalSimulationStatus` (`projected`, `already_achieved`, `zero_contribution`, `invalid_input`, `overflow`). |
| **Scenario comparison** | Premature or unnecessary | Single baseline-vs-hypothetical delta suffices today. |

---

## 4. Future Domain Compatibility

All future scenarios should remain **pure functions in `src/services/finance/`** sharing `money.ts` (`toMinorUnits` / `fromMinorUnits`) and `DataProvenance`:
- **Budget adjustment scenarios:** Low effort; reuse `computeBudgetStatuses` & `computeAvailableToSpend`.
- **Affordability scenarios:** Low–medium effort; reuse `computeAvailableToSpend` (verified cash vs. projected allowance).
- **Monthly cash-flow & irregular-income scenarios:** Medium effort; require explicit min/expected/max income bands.
- **Debt repayment scenarios:** Higher effort; require APR/interest-rate fields not yet in the domain model.

---

## 5. Recommended Sequence

1. **Keep** `simulateGoalContribution` as-is (no premature refactor).
2. When adding **Scenario #2 (Budget Adjustment or Affordability)**, introduce a tiny shared numeric-input parser (reject scientific notation, handle commas) and `baselineKind` provenance field.
3. Preserve the boundary: **deterministic finance layer calculates → AI explains → user explicitly approves any real mutation.**
