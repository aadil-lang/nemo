# Nemo 2.9.8E — Unified What If? Experience & Cash Flow UI Report

**Date:** 2026-12-19  
**Scope:** Unified **What If?** entry point and `CashFlowWhatIfCard` inside `PlanScreen`.

---

## 1. Files Changed

- **Created:** `src/components/CashFlowWhatIfCard.tsx` — connects `simulateMonthlyCashFlow` and `computeActualVerifiedBalance` with explicit `parseCurrencyInput` fields, duration selector (`3 / 6 / 12 / 24` mo), baseline-vs-scenario `react-native-svg` polyline chart (with zero-line and screen-reader summary), shortfall banner, compact monthly breakdown, Reset, and Ask Nemo (`openNemoWithPrompt`) handoff.
- **Modified:** `src/screens/PlanScreen.tsx` — added compact **WHAT IF? SCENARIOS** strip (`Cash Flow`, `Budgets`, `Goals`) directly above `SegmentedControl`, linking to `CashFlowWhatIfCard` and the existing Budget/Goal What If? panels without duplicating calculation logic.
- **Created:** `docs/product/NEMO_2_9_8E_IMPLEMENTATION_REPORT.md` — this report.

---

## 2. Safety & Verification

- No backend, Supabase, LangGraph, or dependency changes.
- Missing opening balance/income/expenses never default to `₹0` (displays `insufficient_baseline` guidance).
- Negative closing balances are labeled **projected shortfall** (never actual overdraft).
- `Ask Nemo` pre-fills the composer without auto-sending.
- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **139 passed, 0 failed, 6 skipped** (145 total; exit `0`; 6 skipped are gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
- **Remaining Device Verification:** Verify SVG chart rendering, keyboard avoidance inside `CashFlowWhatIfCard`, light/dark contrast, and TalkBack summaries on `emulator-5554` / physical device.
