# Nemo 2.9.10B — Financial Intelligence Architecture Restructuring Plan

**Date:** 2026-12-19  
**Baseline:** [NEMO_2_9_10A_SYSTEM_ARCHITECTURE_AUDIT.md](file:///c:/Projects/Nemo/docs/product/NEMO_2_9_10A_SYSTEM_ARCHITECTURE_AUDIT.md)  
**Type:** Planning & architecture blueprint only (no application code, tests, dependencies, or schemas modified).

---

## 1. Executive Assessment

Nemo is ready to evolve into a unified **Financial Intelligence & Decision System** via **small, incremental extractions**—not a rewrite, microservices, or a new state/navigation framework.

The recommended strategy is **release-first, refactor-alongside-features**:
1. Ship the already-built `2.9.5A`–`2.9.9I` work to Render and verify on-device first.
2. Perform targeted, behavior-preserving splits only where they directly unlock maintainability or upcoming capabilities (`financeEngine.ts`, `NemoStoreContext.tsx`, `PlanScreen.tsx`).
3. Build the 9 future decision capabilities on top of small, composable pure functions inside `src/services/finance/` and the single unified `sendNemoPrompt` → `/v1/agent/turn` pipeline.

---

## 2. Target Layered Architecture

```mermaid
flowchart TB
  P["Presentation Layer\n(Home, Activity, Plan, Nemo, Profile, SimulationWorkspaceModal)"]
  A["Application Layer\n(NemoStoreContext slices, workspaceController, sendNemoPrompt)"]
  D["Domain Layer\n(ledger/money, budgets & goals, scenarios, insights, proposal rules)"]
  I["Infrastructure Layer\n(Supabase repos/RPCs, AsyncStorage continuity, Hono/LangGraph, Gemini/Groq)"]

  P --> A
  A --> D
  A --> I
  I --> D
```

### Layer Rules
- **Presentation:** Renders UI, dispatches intents, never computes authoritative financial numbers or talks directly to Supabase/LLM endpoints.
- **Application:** Owns auth epoch, hydration, single canonical `workspace.chatMessages`, `activeScenario`, and cross-tab handoffs (`openActivityWithFilter`, `openNemoWithPrompt`).
- **Domain:** Pure TypeScript functions using integer minor units (`money.ts`); zero React Native, AsyncStorage, or network imports; shared verbatim between mobile and backend.
- **Infrastructure:** Supabase repositories/RPCs (`nemo_confirm_proposal_atomic`), `AsyncStorage` envelopes, Hono routes, `PostgresSaver`, and Gemini/Groq adapters.

---

## 3. Recommended Incremental Extraction Order

1. **Milestone R0 (Release-Readiness Blocker — Before Refactoring):**
   - Commit & push `2.9.5A`–`2.9.10B` to `origin/master` so Render deploys `2.9.9G` (`scenarioLlm.ts`) + Option 1.
   - Verify live `/v1/agent/turn` scenario conversation and rebuild/verify the Android APK.
2. **Milestone R1 (`financeEngine.ts` Split — 1,403 lines, Low Risk):**
   - Keep `src/services/finance/financeEngine.ts` as a **barrel re-export** so zero callers break.
   - Extract cohesive pure submodules: `ledger.ts` (transactions, income/expense metrics, refunds/transfers/CC), `budgetsAndGoals.ts`, `availableCash.ts`, `insights.ts`, and `scenarios.ts` (`simulateGoalContribution`, `simulateCategoryBudget`, `simulateMonthlyCashFlow`).
   - *Tests:* Existing `npm test` + `npm --prefix backend test` must pass identically.
3. **Milestone R2 (`NemoStoreContext.tsx` Slice Hooks — 1,692 lines, Medium Risk):**
   - Keep one authoritative `NemoStoreContext` provider and identical public hook API (`useNemoStore()`).
   - Extract internal hooks: `useActiveScenarioState` (version guards + clear-on-sign-out) and `usePendingNavigationHandoffs` (`pendingActivityFilter`, `pendingNemoPrompt`).
4. **Milestone R3 (`PlanScreen.tsx` Section Subcomponents — 1,224 lines, Low Risk):**
   - Extract `BudgetsSection`, `GoalsSection`, and `AccountsSection` while keeping `PlanScreen` as the thin coordinator with the unified **WHAT IF? SCENARIOS** strip.
5. **Milestone R4 (Security Improvement — Separate Milestone):**
   - Encrypt local `AsyncStorage` continuity envelopes at rest (using `expo-secure-store` for the encryption key).

---

## 4. Shared Financial Decision Architecture

Every future decision tool reuses these separated concepts (no universal "god engine"):
- **Actual facts** (`verified` / `user_entered` accounts & recorded transactions).
- **Expected items** (planned `incomeSources` & future commitments).
- **Hypothetical assumptions** (request-scoped, versioned `ActiveScenarioState`).
- **Deterministic projections** (pure minor-unit functions returning `status`, `isEstimate: true`, `disclosure`).
- **Explanations** (LLM grounded in the deterministic JSON output via `sendNemoPrompt`).
- **Approved actions** (separate `pendingProposal` → explicit user approval → `nemo_confirm_proposal_atomic`).

**Safety invariants enforced:**
- Zero double-counting of historical transactions (opening cash is as-of balance).
- Savings contributions reduce liquid cash without becoming consumption expenses.
- LLM responses never override calculated values or mutate scenario/financial state directly.
- Auth-epoch and `scenarioId`/`baseVersion` checks prevent stale or cross-user leakage.

---

## 5. Future Capability Readiness Matrix

| Capability | Existing Reusable Modules | Missing Modelling / Inputs | Likely Order |
| :--- | :--- | :--- | :--- |
| **1. Financial Resilience Simulator** | `simulateMonthlyCashFlow`, `computeActualVerifiedBalance`, `SimulationWorkspaceModal` | Emergency-fund goal depletion coupling | **Next (#1)** |
| **2. Can I Actually Afford This?** | `computeAvailableToSpend`, `simulateMonthlyCashFlow` | Purchase amount, payment mode (cash vs. EMI), minimum buffer | **#2** |
| **3. Irregular Income Simulator** | `simulateMonthlyCashFlow`, `incomeSources` (`irregular`) | Min / expected / max income bands | **#3** |
| **4. Salary Day Simulator** | `computeMonthlyIncomeMetrics`, `budgets`, `savingsGoals` | Priority allocation rules & fixed commitments | **#4** |
| **5. Life Event Simulator** | `activeScenario.ts`, `simulateMonthlyCashFlow` | Event templates (relocation, child, marriage) | **#5** |
| **6. Commitment Calendar** | `incomeSources` (`frequency`), `transactions` | Recurring-expense / EMI / bill due-date table (DB migration) | **#6** |
| **7. Decision Comparison Studio** | `simulateMonthlyCashFlow`, `BudgetRingChart` | Side-by-side multi-scenario array in `activeScenario` | **#7** |
| **8. Money Story / Decision Replay** | `ai_action_audit`, `transactions`, `insights` | Period-over-period snapshot diffing | **#8** |
| **9. Nemo Watch** | `backend/src/app.ts` (`/v1/notifications/run` stub returning `501`) | Scheduler, notification preferences, push delivery | **#9** |

---

## 6. Recommended Immediate Next Milestone

**Milestone R0:** Commit and push `2.9.5A`–`2.9.10B` to `origin/master` so Render deploys `2.9.9G` (`scenarioLlm.ts`) + Option 1 (`sendNemoPrompt` unification), then run the live end-to-end conversational simulation test on `https://nemo-nha3.onrender.com`.
