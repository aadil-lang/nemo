# Nemo 2.9.7A — Plan Experience & Character Integration Audit

**Date:** 2026-12-19  
**Audit Type:** Read-only product and source-code audit (no code, tests, dependencies, assets, or backend modified).  
**Primary File Inspected:** `src/screens/PlanScreen.tsx` (lines 12–26, 255–317, 437)

---

## 1. Executive Verdict

**Verdict: Functional Management Screen, Weakly Connected to the Experience Loop**

`PlanScreen.tsx` solidly implements CRUD for Budgets, Goals, and Accounts & Income via `SegmentedControl`, grounded in `financeEngine.ts` (`computeSavingsGoalProgress`, `BudgetRingChart`). However, it operates as a **standalone island**: it has **zero outgoing contextual handoffs** to `Activity` or `Nemo`, duplicates `BudgetRingChart` from `HomeScreen`, and lacks deterministic forward-looking scenario (*What If?*) modeling.

---

## 2. Existing Plan Architecture & Capabilities

- **Sections (`SegmentedControl`, line 290):** `budgets`, `goals`, `accounts` (with `sectionFade` transition).
- **Budgets (`line 300`):** Renders `Overall Monthly Budget` with `BudgetRingChart` (`line 317`) and category budget cards with create/edit/delete.
- **Goals (`line 437`):** Uses `computeSavingsGoalProgress(goal)` from `financeEngine.ts` with milestone celebration banner (`celebrationMsg`, line 280).
- **Accounts & Income:** Lists accounts, balances, and income sources with expected-vs-received distinctions.
- **Character (`line 271`):** Renders bare `NemoCharacter` (`presentation="compact"`) via `selectPlanNemoState({ hasGoalMilestoneCelebration: Boolean(celebrationMsg), hasOverBudget: budgetStatuses.some((b) => b.status === 'over_budget') })`.

---

## 3. Goal Experience Assessment

- **Status:** **Pass (Tracking) / Not implemented (Simulation)**
- **Verified in source:** `computeSavingsGoalProgress(goal)` drives goal cards; `celebrationMsg` triggers `StateBanner` (`kind="success"`, line 281) and `'celebrating'` state in `selectPlanNemoState`.
- **Gap:** Users cannot preview what changing a monthly contribution does to completion timing, nor hand a goal shortfall directly into **Nemo**.

---

## 4. Budget Experience Assessment

- **Status:** **Pass (Core) / Partial (Drill-Down)**
- **Verified in source:** `BudgetRingChart` (`line 317`) and `budgetStatuses` accurately reflect `financeEngine.ts` spending net of refunds and excluding transfers/savings contributions.
- **Gap:** Category budget cards do not drill down into filtered **Activity** transactions (`openActivityWithFilter`), nor offer a contextual **"Ask Nemo why"** handoff on `over_budget` categories.

---

## 5. Character-Led Coaching Opportunities

| Opportunity | Trigger Condition | Source Data | Character State | Destination / Action |
| :--- | :--- | :--- | :--- | :--- |
| **Over-Budget Coach Strip** | Any `budget.status === 'over_budget'` | `budgetStatuses` | `concerned` | Tap → open **Nemo** (or filter **Activity** to expenses) |
| **Goal Milestone Moment** | `Boolean(celebrationMsg)` | `celebrationMsg` / `savingsGoals` | `celebrating` (`nemo-jar.png`) | Dismiss or view goal progress |
| **Setup / Empty-State Guide** | Zero budgets or zero goals in selected section | `budgets.length === 0` / `savingsGoals.length === 0` | `idle` | Primary CTA to create first budget/goal |

*Note: Reuse `CompanionStage` (`variant="strip"`) conditionally—do not add a permanent extra character card when no real signal is active.*

---

## 6. Visualization Opportunities

- **Already Implemented:** `BudgetRingChart` (overall budget consumption).
- **Missing / Opportunity (P2):** Deterministic **Goal Contribution Simulator (*What If?*)** — shows projected completion date delta from contribution adjustments using integer minor-unit arithmetic, explicitly badged **Projected / Simulated**.

---

## 7. End-to-End Journey Assessment

| Journey | Status | Gap Found |
| :--- | :--- | :--- |
| **Home insight → Plan → Activity detail** | **Partial** | Home navigates to Plan, but Plan has **no** outgoing call to `openActivityWithFilter` or `setActiveTab('Activity')`. |
| **Plan goal shortfall → Nemo → Proposal → Approval** | **Not implemented** | No contextual Plan → Nemo handoff button exists in `PlanScreen.tsx`. |
| **Budget warning → Nemo conversation** | **Not implemented** | Over-budget state switches `NemoCharacter` to `concerned`, but offers no tap-to-ask-Nemo action. |
| **Incomplete financial info → honest limitations** | **Pass** | Missing overall budget/goals do not fabricate zero-balances or projected values. |

---

## 8. Safety & Regression Assessment

- **Status:** **Pass** — All amounts remain owned by `financeEngine.ts`; expected income is distinct from recorded income; savings contributions and transfers remain excluded from ordinary spending; all mutations flow through existing authenticated persistence/atomic boundaries.

---

## 9. Prioritised Gaps

- **P0:** None.
- **P1:** Add outgoing cross-tab handoffs in `PlanScreen.tsx`:
  - Category budget / over-budget warning → `openActivityWithFilter('expenses')` and `setActiveTab('Nemo')`.
  - Conditional `CompanionStage` (`variant="strip"`) when `over_budget` or `celebrationMsg` is active (reusing `buildHomeCompanionAccessibilityLabel` pattern so screen readers hear the message).
- **P2:** Add deterministic *What If?* goal contribution simulator inside `Plan → Goals` (explicitly badged **Projected / Simulated**).

---

## 10. Recommended Next Milestone

**Nemo 2.9.7B — Plan Connected Experience & Conditional Coaching:** Add `CompanionStage` (`variant="strip"`) for real `over_budget`/milestone moments in `PlanScreen.tsx` plus direct **Activity** (`openActivityWithFilter('expenses')`) and **Nemo** (`setActiveTab('Nemo')`) handoffs.
