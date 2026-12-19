# Nemo 2.9.8C — Cash-Flow What If? Architecture & Readiness Audit

**Date:** 2026-12-19  
**Audit Type:** Read-only finance architecture and product capability audit (no application code, tests, dependencies, or schemas modified).  
**Primary Sources:** `src/services/finance/financeEngine.ts`, `src/services/finance/money.ts`, `src/services/globalisation/locale.ts`, `src/types/domain.ts`, `tests/goalWhatIf.test.ts`, `tests/budgetWhatIf.test.ts`.

---

## 1. Executive Verdict

**Verdict: Ready for a Single-Month / Multi-Month Explicit-Input Cash-Flow Simulator**

Nemo's existing `financeEngine.ts` provides strong deterministic minor-unit primitives for **opening verified cash**, **recorded vs. expected income**, **net expenses (after refunds, excluding transfers & savings)**, **savings contributions**, and **credit-card liability**. However, the domain model does **not** currently distinguish *recurring* vs. *variable* expenses automatically or store *expected payment dates* for recurring bills, so any initial cash-flow simulator must rely on **explicit user-entered baseline/hypothetical deltas** rather than inferred recurring patterns.

---

## 2. Financial Data & Provenance Map

| Metric | Existing Function (`financeEngine.ts`) | Provenance / Status | Double-Counting Risk |
| :--- | :--- | :--- | :--- |
| **Opening available cash** | `computeActualVerifiedBalance` | `verified` / `user_entered` | Low if kept separate from projected income. |
| **Recorded income** | `computeMonthlyIncomeMetrics` | Recorded transactions (`occurredAt`) | Safe when isolated from expected income. |
| **Expected (unreceived) income** | `computeMonthlyIncomeMetrics` | `estimated` / planned `incomeSources` | **High** if added to verified cash instead of projected cashflow. |
| **Net recorded expenses** | `computePeriodExpenseMetricsMinor` | Recorded transactions (net of refunds) | Transfers & savings already excluded. |
| **Savings contributions** | `computePeriodExpenseMetricsMinor` | Recorded movements | Excluded from ordinary spending. |
| **Credit-card liability** | `computeCreditCardLiability` | Account balance | Repayments must never be counted as a second expense. |
| **Recurring vs. variable expenses** | *Not implemented* | Unavailable automatically | Requires explicit user inputs in v1. |
| **Monthly closing cash position** | *Not implemented as a simulator* | Derivable from verified cash + explicit deltas | Must remain badged **Projected / Simulated**. |

---

## 3. Temporal Modelling Assessment

- `isDateInPeriod` uses `occurredAt` for reporting period membership (while `postedAt` is stored separately when available).
- `incomeSources` store `frequency` (`monthly`, `biweekly`, `weekly`, `quarterly`, `annual`, `irregular`), but there is **no** general recurring-expense schedule or expected bill due-date table.
- Therefore, **period-level monthly projections** are safe when stated explicitly as equal monthly assumptions, whereas **day-level bill timing / exact overdraft dates** are not yet supported.

---

## 4. Scenario Feasibility Matrix

| Scenario | Classification | Notes |
| :--- | :--- | :--- |
| **1. Income interruption (1+ months)** | **Supported with explicit user inputs** | Subtract monthly income delta from baseline projected net cashflow. |
| **2. Income increase / decrease** | **Supported with explicit user inputs** | Pure minor-unit delta on monthly income. |
| **3. Temporary unexpected expense** | **Supported with explicit user inputs** | One-time deduction in selected month(s). |
| **4. Variable spending reduction** | **Supported with explicit user inputs** | User supplies monthly reduction amount. |
| **5. Savings contribution change** | **Supported with explicit user inputs** | Shifts cash between liquid balance & goal without double-counting as expense. |
| **6. Recurring expense increase** | **Requires additional domain modelling** (unless user enters total monthly delta) | No recurring-expense table exists yet. |
| **7. Multiple simultaneous changes** | **Supported with explicit user inputs** | Combine explicit deltas in one pure minor-unit function. |

---

## 5. Recommended First Implementation & Minimal Architecture

- **Smallest useful v1:** One pure function `simulateMonthlyCashFlow(...)` in `src/services/finance/financeEngine.ts` (no generic scenario framework), reusing `toMinorUnits` / `fromMinorUnits` and `parseCurrencyInput`.
- **Inputs (explicit, non-mutating):** `openingCash`, `monthlyIncome`, `monthlyExpenses`, `monthlySavings`, `oneTimeShock?`, `months` (capped, e.g. `1–24`).
- **Safety boundaries:**
  - Deterministic engine calculates; AI only explains results; user explicitly approves real actions.
  - Budget allocations never create cash or act as expenses.
  - Missing opening cash or baseline inputs fail honestly (`insufficient_baseline`) rather than inventing `0`.
  - Clearly disclose: *"Projected estimate · Assumes steady monthly cashflow · No interest or returns."*

---

## 6. Cross-App Connection (Future UI Scope)

- **Home:** Current verified cash vs. projected allowance.
- **Activity:** Recorded history that feeds baseline metrics.
- **Plan:** Host controls for the deterministic simulator.
- **Nemo:** Pre-filled `Ask Nemo` handoff (`openNemoWithPrompt`) to discuss trade-offs.
- **Profile:** Preferences and data/consent controls.
