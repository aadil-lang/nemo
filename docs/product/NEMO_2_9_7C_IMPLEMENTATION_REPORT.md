# Nemo 2.9.7C — Deterministic Goal What If? Implementation Report

**Date:** 2026-12-19  
**Scope:** Deterministic minor-unit goal contribution simulator inside `Plan → Goals`.

---

## 1. Files Changed

- `src/services/finance/financeEngine.ts` — added `simulateGoalContribution(goal, hypotheticalMonthlyContribution, { baselineMonthlyContribution })` with integer minor-unit arithmetic (`toMinorUnits` / `fromMinorUnits`), overflow/NaN/negative/zero guards, `MAX_SIMULATION_MONTHS = 1200` cap, and explicit disclosure.
- `src/screens/PlanScreen.tsx` — added expandable per-goal **What If?** simulator with numeric input, projected completion timeline vs. baseline target pace, explicit estimate disclosure, **Reset**, and **Ask Nemo** handoff (`openNemoWithPrompt`).
- `tests/goalWhatIf.test.ts` — 4 focused tests covering zero, below/above baseline, already achieved (equal & greater), missing baseline, invalid/negative/NaN/Infinity, overflow cap, minor-unit ceiling rounding, and non-mutation.
- `docs/product/NEMO_2_9_7C_IMPLEMENTATION_REPORT.md` — this report.

---

## 2. Calculation Convention & Safety

- **Convention:** Equal monthly contributions at `0%` interest/returns, rounded up to whole months (`Math.ceil(remainingMinor / monthlyMinor)`). Disclosed verbatim in the UI: *"Estimate only · 0% interest/returns assumed · Equal monthly contributions"*.
- **Safety:** Simulation is strictly read-only — it never mutates persisted goals, never creates transactions/savings contributions, and never auto-sends prompts to Nemo.

---

## 3. Verification

- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **132 passed, 0 failed, 6 skipped** (138 total; exit `0`; 6 skipped are gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
- **Remaining Device Verification:** Verify What If? toggle, keyboard input, Reset, and Ask Nemo handoff on `emulator-5554` / physical device.
