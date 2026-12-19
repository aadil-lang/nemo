# Nemo 2.9.8B — Budget What If? Implementation Report

**Date:** 2026-12-19  
**Baseline:** [NEMO_2_9_8A_SCENARIO_ARCHITECTURE_AUDIT.md](file:///c:/Projects/Nemo/docs/product/NEMO_2_9_8A_SCENARIO_ARCHITECTURE_AUDIT.md)

---

## 1. Files Changed

- `src/services/finance/financeEngine.ts` — added shared `parseCurrencyInput(raw)` (supports commas, rejects scientific notation/negatives/empty) and `simulateCategoryBudget(...)` (pure minor-unit arithmetic, `doesChangeAvailableCash: false`, explicit disclosure).
- `src/screens/PlanScreen.tsx` — added expandable per-category **What If?** simulator panel with Reset and Ask Nemo handoff (`openNemoWithPrompt`), using `parseCurrencyInput`.
- `tests/budgetWhatIf.test.ts` — 3 focused test suites covering `parseCurrencyInput`, increase/decrease/equal/over-budget, zero budget, invalid/negative inputs, minor-unit precision, `overallBudgetLimit` preservation, and non-mutation.
- `docs/product/NEMO_2_9_8B_IMPLEMENTATION_REPORT.md` — this report.

---

## 2. Safety & Verification

- Increasing a category budget never changes `overallBudgetLimit` or creates additional available cash (`doesChangeAvailableCash: false`).
- Simulation is strictly read-only and never persists hypothetical values or auto-sends prompts.
- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **135 passed, 0 failed, 6 skipped** (141 total; exit `0`; 6 skipped are gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
- **Remaining Device Verification:** Verify Budget What If? toggle, keyboard input, Reset, and Ask Nemo handoff on `emulator-5554` / physical device.
