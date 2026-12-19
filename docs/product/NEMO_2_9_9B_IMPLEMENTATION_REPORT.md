# Nemo 2.9.9B — Conversational Simulation Workspace Report

**Date:** 2026-12-19  
**Baseline:** [NEMO_2_9_9A_SIMULATION_WORKSPACE_AUDIT.md](file:///c:/Projects/Nemo/docs/product/NEMO_2_9_9A_SIMULATION_WORKSPACE_AUDIT.md)

---

## 1. Files Changed

- **Created:** `src/services/finance/activeScenario.ts` — `ActiveScenarioState`, `createCareerBreakScenario`, `deriveActiveScenarioResult`, `updateActiveScenarioAssumptions` (version-checked, rejects stale/invalid), `parseConversationalScenarioProposal` (returns reviewable patch, never mutates state), `buildScenarioConversationContext`.
- **Created:** `src/components/SimulationWorkspaceModal.tsx` — full-screen `Modal` presenting Career Break / Income Interruption with baseline-vs-scenario SVG polyline chart, monthly projection rows, direct `parseCurrencyInput` fields, floating `64×64` Nemo companion button, collapsible bottom sheet with explicit `Apply Change` / `Dismiss` confirmation, and `Continue in Nemo Chat →` handoff.
- **Modified:** `src/store/NemoStoreContext.tsx` — added `activeScenario`, `openCareerBreakSimulation`, `closeSimulationWorkspace`, `updateScenarioAssumptions`, and automatic clear on sign-out / account switch.
- **Modified:** `App.tsx` — mounted `<SimulationWorkspaceModal />` alongside `<QuickActionsModal />`.
- **Modified:** `src/screens/NemoScreen.tsx` — added explicit `"Simulate a career break →"` launch button in the greeting stage (never auto-launched from LLM text).
- **Created:** `tests/activeScenario.test.ts` — 3 focused tests covering creation, version increments, stale/invalid rejection, proposal parsing without mutation, and conversation context construction.
- **Created:** `docs/product/NEMO_2_9_9B_IMPLEMENTATION_REPORT.md` — this report.

### Personal Companion Experience Update
- Added `describeScenarioMeaningfully(scenario, result)` to `src/services/finance/activeScenario.ts` for calm, judgment-free scenario summaries grounded in the deterministic result (missing baseline, projected shortfall + month, or steady runway) without narrating every keystroke.
- Integrated `CompanionStage` (`variant="strip"`) at the top of `SimulationWorkspaceModal.tsx` and reused the same grounded summary inside the floating companion bottom sheet.

---

## 2. Safety & Lifecycle Guarantees

- Calculated results are always derived via `simulateMonthlyCashFlow` — never stored as canonical financial records.
- `activeScenario` is cleared immediately when `session?.userId` changes or signs out.
- Conversational assumption changes require explicit user confirmation (`Apply Change`) and are rejected if `baseVersion !== current.version`.
- No backend, Supabase schema, LangGraph, or dependency changes.

---

## 3. Verification

- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **142 passed, 0 failed, 6 skipped** (148 total; exit `0`; 6 skipped are gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
- **Remaining Device Verification:** Rebuild APK and verify full end-to-end loop, floating companion sheet, keyboard avoidance, dark/light themes, `reducedMotion`, and TalkBack on `emulator-5554` / physical device.
