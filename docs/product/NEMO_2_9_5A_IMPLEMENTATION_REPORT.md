# Nemo 2.9.5A — Visual Foundation & Home Experience Implementation Report

**Date:** 2026-12-18  
**Scope:** Home experience enhancement with interactive Money Flow grounded in `financeEngine.ts`.

---

## 1. Files Changed

- **Created:** `src/components/MoneyFlowSummary.tsx`
- **Modified:** `src/screens/HomeScreen.tsx`
- **Created:** `docs/product/NEMO_2_9_5A_IMPLEMENTATION_REPORT.md`

---

## 2. Before / After Experience

- **Before:** `HomeScreen` displayed verified cash vs. projected allowance, `BudgetRingChart`, account balances, insights, and recent transactions, but lacked a dedicated interactive Money Flow summary separating recorded income, net spending, and savings movements.
- **After:** Added `MoneyFlowSummary` to `HomeScreen` with three selectable segments (`Recorded Income`, `Net Spending`, `Savings Moved`), contextual notes (including expected-vs-received income distinction and refund/transfer exclusions), an honest empty state when no period data exists, and direct `Activity →` drill-down.

---

## 3. Financial Data Sources & Safety

- Uses `computeMonthlyIncomeMetrics` and `computePeriodExpenseMetricsMinor` from `src/services/finance/financeEngine.ts` (integer minor units).
- Preserves existing `workspaceSnapshotStatus === 'cached_offline'` banner, auth-epoch protections, and `reducedMotion` support.
- No changes to backend, Supabase schema, LangGraph, or other tabs (`Activity`, `Plan`, `Nemo`, `Profile`).

---

## 4. Verification

- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **125 passed, 0 failed, 6 skipped** (131 total; exit `0`; 6 skipped are gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
- **Android Build Status:** No new native dependencies added; existing durable Android release build configuration (`plugins/withAndroidWindowsBuildPaths.js`) remains intact.
