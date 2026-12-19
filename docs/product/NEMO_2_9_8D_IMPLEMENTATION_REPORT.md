# Nemo 2.9.8D — Deterministic Cash-Flow What If? Implementation Report

**Date:** 2026-12-19  
**Baseline:** [NEMO_2_9_8C_CASH_FLOW_SCENARIO_AUDIT.md](file:///c:/Projects/Nemo/docs/product/NEMO_2_9_8C_CASH_FLOW_SCENARIO_AUDIT.md)

---

## 1. Files Changed

- `src/services/finance/financeEngine.ts` — added `simulateMonthlyCashFlow(...)` (pure integer minor-unit month-by-month liquid cash-flow simulator, `1–24` months, `oneTimeExpense`, `incomeOverride`, `expenseDelta`, `savingsDelta`, `isShortfall`, `insufficient_baseline` / `invalid_input` / `overflow` guards).
- `tests/cashFlowWhatIf.test.ts` — 4 focused tests covering month-by-month math, savings reducing liquid cash without becoming consumption, one-time expense isolation & shortfall detection, income interruption duration, insufficient baseline, invalid inputs, minor-unit precision, and non-mutation.
- `docs/product/NEMO_2_9_8D_IMPLEMENTATION_REPORT.md` — this report.

---

## 2. Accounting & Safety Model

- **Opening Cash:** Uses as-of balance (`computeActualVerifiedBalance` semantics) so historical transactions are **never** re-applied or double-counted.
- **Savings & Consumption:** Savings contributions reduce projected liquid cash (`netMinor = income - expenses - savings - oneTime`) without being added to `expenses`.
- **Shortfalls:** Negative `closingCash` sets `isShortfall: true` and `firstShortfallMonth`, framed as a **projected shortfall**, never an actual overdraft.
- **Missing Data:** Missing `openingCash`, `monthlyIncome`, or `monthlyExpenses` returns `insufficient_baseline` rather than substituting `0`.

---

## 3. Verification

- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **139 passed, 0 failed, 6 skipped** (145 total; exit `0`; 6 skipped are gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
- **Scope Note:** Plan UI wiring for `simulateMonthlyCashFlow` can follow once you want the interactive card exposed in `Plan → Accounts`; core deterministic engine + tests are complete and verified.
