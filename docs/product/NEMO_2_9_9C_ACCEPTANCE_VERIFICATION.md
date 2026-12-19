# Nemo 2.9.9C — Simulation Workspace Acceptance & Conversational Loop Verification

**Date:** 2026-12-19  
**Scope:** Verification of 2.9.9B (`activeScenario.ts`, `SimulationWorkspaceModal.tsx`, `NemoStoreContext.tsx`, `NemoScreen.tsx`, `App.tsx`).

---

## 1. Conversational Experience: Implemented vs. Local-Only

| Interaction | Status | Evidence |
| :--- | :--- | :--- |
| **Open career-break simulation from Nemo** | **Verified in source** | `NemoScreen.tsx` calls `openCareerBreakSimulation('Nemo')` via explicit button (`"Simulate a career break →"`). |
| **Floating companion bottom sheet** | **Local proposal interface** | Uses `parseConversationalScenarioProposal` (deterministic regex parser for break duration, horizon, expenses, savings). **Does not call `/v1/agent/turn` inline.** |
| **Review, Dismiss & Apply proposed change** | **Verified in source & tests** | `Apply Change` calls `updateScenarioAssumptions(proposal.baseVersion, proposal.patch)`, incrementing `version`; `Dismiss` clears proposal with zero state change. |
| **Direct assumption edits & sync** | **Verified in source** | `handleFieldUpdate` updates the same `activeScenario` state and increments `version`, keeping `describeScenarioMeaningfully` and `buildScenarioConversationContext` synchronized. |
| **Free-form LLM conversation with scenario context** | **Handoff only (pre-fill)** | `"Continue in Nemo Chat →"` closes the modal and calls `openNemoWithPrompt(buildScenarioConversationContext(...))` without auto-sending. |

---

## 2. Financial Correctness & Automated Tests

- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **142 passed, 0 failed, 6 skipped** (148 total; exit `0`).
  - The 6 skipped tests are gated on `NEMO_PG_DOCKER_TEST=1` (3) and `.env.test.local` live Supabase credentials (3).
- `tests/activeScenario.test.ts`, `tests/cashFlowWhatIf.test.ts`, `tests/budgetWhatIf.test.ts`, `tests/goalWhatIf.test.ts` all pass:
  - As-of opening cash semantics (no historical double-counting).
  - Savings reduce liquid cash without becoming consumption expenses.
  - Missing baseline returns `insufficient_baseline` (never defaults to `₹0`).
  - Stale-version updates (`baseVersion !== current.version`) are rejected.
  - Canonical accounts, transactions, budgets, and goals are never mutated.

---

## 3. APK Build & Device Verification

- **Release APK Build:** `.\gradlew.bat assembleRelease --no-daemon --console plain` — **`BUILD SUCCESSFUL in 1m 53s`**.
  - Output: `C:\Projects\Nemo\android\app\build\outputs\apk\release\app-release.apk` (`91,709,259` bytes).
- **Emulator (`emulator-5554`) Install & Interactive QA:** **Blocked / Not Verified.** `adb install -r` hung for >3m29s after the build completed and was cancelled.
- **Physical Device:** Not attached / not tested.

---

## 4. Remaining Blockers & Recommended Next Step

1. Restart `emulator-5554` (or install `app-release.apk` on a physical phone) to run interactive UI, keyboard, light/dark, `reducedMotion`, and TalkBack checks.
2. **Next Feature Milestone (when ready):** Wire inline `/v1/agent/turn` structured scenario context + assumption-patch proposals into the floating companion bottom sheet so users can have true free-form LLM discussions without leaving the workspace.
