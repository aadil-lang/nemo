# Nemo 2.9.9A — Conversational Simulation Workspace: Architecture & Readiness Audit

**Date:** 2026-12-19  
**Audit Type:** Read-only architecture and product-readiness audit (no application code, tests, dependencies, or backend modified).  
**Core Loop Evaluated:** Nemo conversation → full-screen Simulation Workspace → floating Nemo companion → assumption update → return to conversation.

---

## 1. Executive Verdict

**Verdict: Ready to Build as a Full-Screen Overlay Modal Powered by Existing `simulateMonthlyCashFlow`**

Nemo already has the deterministic calculation engine (`simulateMonthlyCashFlow`, `simulateCategoryBudget`, `simulateGoalContribution`), the modal/overlay pattern (`QuickActionsModal`, `TransactionDetailModal`), the reusable character stage (`CompanionStage`), and the centralized store (`NemoStoreContext`). No new navigation library, permanent tab, or backend schema change is required for the first vertical slice.

---

## 2. Existing Architecture & Verified Implementation

- **Navigation (`App.tsx`):** Single state-driven five-tab shell (`Home`, `Activity`, `Plan`, `Nemo`, `Profile`) with `Modal`-based overlays (`QuickActionsModal`). No React Navigation or Expo Router stack exists.
- **Deterministic Simulations (`src/services/finance/financeEngine.ts`):**
  - `simulateMonthlyCashFlow` (1–24 months, `oneTimeExpense`, `incomeOverride`, `expenseDelta`, `savingsDelta`, `isShortfall`, `firstShortfallMonth`, `insufficient_baseline`).
  - `simulateCategoryBudget` & `simulateGoalContribution`.
  - `parseCurrencyInput` (commas/decimals; rejects scientific notation/negatives/empty).
- **Existing UI (`src/components/CashFlowWhatIfCard.tsx`, `src/screens/PlanScreen.tsx`):** Compact inline card with SVG baseline-vs-scenario polyline chart, shortfall banner, Reset, and `openNemoWithPrompt` handoff.
- **State & Persistence (`src/store/NemoStoreContext.tsx`):** Holds `activeTab`, `workspace`, `pendingActivityFilter`, `pendingNemoPrompt`. No active scenario state exists yet.
- **Backend / LangGraph (`backend/src/agent/conversationGraph.ts`):** Handles `/v1/agent/turn` with `PostgresSaver` checkpointing. Does **not** currently accept structured active-scenario context or emit `open_simulation` actions.

---

## 3. Recommended Navigation / Presentation Model

Use a **full-screen React Native `<Modal animationType="slide" presentationStyle="fullScreen">`** (`SimulationWorkspaceModal`) hosted inside `App.tsx` alongside `QuickActionsModal`.
- **Why:** Matches Nemo's existing modal architecture, avoids adding a permanent 6th tab or introducing a new navigation library, and preserves the underlying `NemoScreen` scroll position and conversation history intact on dismiss.

---

## 4. Floating Nemo Companion Design

- Place a compact **floating `NemoCharacter` button** (bottom-right, safe-area aware, ≥ 56 × 56 px touch target) inside `SimulationWorkspaceModal`.
- Tapping it opens a **bottom sheet overlay** (without unmounting or resetting the simulation) containing a lightweight contextual view reusing `CompanionStage` (`variant="strip"`), current scenario summary, and prompt composer/chips.
- Must respect `reducedMotion`, keyboard avoidance (`KeyboardAvoidingView`), and `accessibilityLabel` announcements. Chart gestures remain unobstructed when collapsed.

---

## 5. Shared Scenario State & Lifecycle

Store one minimal `ActiveScenarioState` in `NemoStoreContext` (ephemeral in-memory for v1; optionally persisted locally per account in a later milestone):
- `scenarioId: string`
- `scenarioType: 'cash_flow'` (extensible to `'budget' | 'goal'` later)
- `originatingTab: PrimaryTab`
- `assumptions: { openingCash, monthlyIncome, monthlyExpenses, monthlySavings, months, incomeOverride?, oneTimeExpense?, expenseDelta?, savingsDelta? }`
- `version: number` (incremented on every local or conversation-driven edit to reject stale updates)
- `updatedAt: string`

**Key Rules:**
1. **Single source of truth:** Slider/input changes and conversation-driven edits both mutate `assumptions` and increment `version`.
2. **Derived, never persisted as truth:** `simulationResult` is always computed synchronously via `simulateMonthlyCashFlow(assumptions)` — never stored as mutable financial records.
3. **Account isolation:** Clear `activeScenario` immediately on sign-out or account switch (same auth-epoch pattern as `workspace`).

---

## 6. First Scenario Readiness: Career Break / Income Interruption

`simulateMonthlyCashFlow` **already supports** a career-break / income-interruption scenario natively:
- `incomeOverride: { amount: 0, durationMonths: N }` models an `N`-month break.
- `openingCash` comes from `computeActualVerifiedBalance` (or explicit user input; never defaults to `₹0`).
- `isShortfall` & `firstShortfallMonth` identify runway exhaustion (labeled **projected shortfall**).
- **Not yet implemented (disclose honestly):** Automatic *emergency-fund goal depletion* coupling and *daily bill timing* / *recurring-expense auto-detection*.

---

## 7. Proposed Incremental Milestones

1. **2.9.9B (Smallest Complete Loop):** Add `activeScenario` state to `NemoStoreContext` + full-screen `SimulationWorkspaceModal` launched from `NemoScreen` (career break / cash flow) with the floating Nemo bottom sheet, local assumption updates, and return-to-conversation preserving state.
2. **2.9.9C (Backend / LangGraph Grounding):** Optionally pass active `scenarioId` + serialized deterministic summary in `/v1/agent/turn` so the LLM can discuss the live scenario and return structured assumption-patch suggestions (still never computing authoritative numbers).
3. **2.9.9D (Persistence & Other Scenarios):** Optionally persist active scenario drafts per account in continuity storage and extend to `budget` and `goal` modes.

---

## 8. Testing Strategy

- **Unit:** Scenario state transitions, version increment / stale update rejection, clear-on-sign-out, `simulateMonthlyCashFlow` determinism, zero mutation of actual accounts/goals/transactions.
- **Integration / Emulator / Device:** Launch from `Nemo`, adjust sliders/inputs, open/close floating companion sheet without losing state, verify keyboard avoidance, dark/light contrast, `reducedMotion`, and TalkBack labels.
- **Backend (2.9.9C):** Verify LLM receives deterministic summary and cannot bypass explicit approval boundaries.

---

## 9. Decisions Requiring Product-Owner Approval

1. Confirm **Career Break / Income Interruption** (`incomeOverride`) as the first immersive scenario.
2. Confirm whether v1 scenario state should be **in-memory only** (reset on cold restart) before adding local continuity persistence.
3. Confirm whether the floating companion should use **local pre-filled handoff** in 2.9.9B before wiring live `/v1/agent/turn` structured assumption patches in 2.9.9C.
