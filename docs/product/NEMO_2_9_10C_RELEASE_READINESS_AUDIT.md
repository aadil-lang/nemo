# Nemo 2.9.10C — Release Readiness & Deployment Preparation Audit

**Date:** 2026-12-19  
**Audit Type:** Read-only release readiness audit (no commits, pushes, edits to code, deploys, or APK rebuilds).

---

## 1. Executive Verdict

**Verdict: Conditionally Ready**

Code, typechecks, and unit tests are green across both frontend and backend. **Two operational steps** are required before release acceptance:
1. Commit and push the verified `2.9.5A`–`2.9.10B` changes (excluding `.gradle-local/` and `supabase/.temp/`) to `origin/master` so Render deploys `2.9.9G` (`scenarioLlm.ts`).
2. Build a **fresh standalone Android release APK** (the current APK was built at `2026-12-19 17:01:51`, before `2.9.9G` + Option 1 `sendNemoPrompt` unification) and run the live end-to-end walkthrough.

---

## 2. Git Release Scope

- **Branch:** `master`
- **HEAD Commit:** `d5df6a4` (*Bind HTTP port before async LangGraph checkpointer setup*)
- **Modified (12 files):** `App.tsx`, `backend/src/agent/core.ts`, `backend/src/index.ts`, `src/screens/ActivityScreen.tsx`, `src/screens/HomeScreen.tsx`, `src/screens/NemoScreen.tsx`, `src/screens/PlanScreen.tsx`, `src/services/ai/agentContracts.ts`, `src/services/character/nemoCharacterMotion.ts`, `src/services/finance/financeEngine.ts`, `src/store/NemoStoreContext.tsx`, `tests/characterMotion.test.ts`.
- **Untracked — Intended for Release:** `backend/src/agent/scenarioLlm.ts`, `backend/tests/scenarioLlm.test.ts`, `src/components/{CashFlowWhatIfCard,CompanionStage,MoneyFlowSummary,SimulationWorkspaceModal}.tsx`, `src/services/finance/activeScenario.ts`, `tests/{activeScenario,budgetWhatIf,cashFlowWhatIf,goalWhatIf}.test.ts`, `docs/product/NEMO_*.md`.
- **Untracked — Exclude from Commit:** `.gradle-local/`, `supabase/.temp/` (plus `.env` / `.env.test.local`, already gitignored).

---

## 3. Integration & Safety Evidence

- **Frontend (`sendNemoPrompt`):** Unified pipeline verified in source (`NemoScreen` & `SimulationWorkspaceModal` → `sendNemoPrompt` → `postAgentTurn` → `workspace.chatMessages`). Shares `threadId: 'default'`, `clientMessageId`, auth refresh, and `isEpochAndUserCurrent` guards.
- **Backend (`core.ts`, `scenarioLlm.ts`):** `scenarioContext` turns route to `deps.scenarioLlm.respond(...)` when configured, with strict JSON/field/range validation (`parseScenarioLlmOutput`). Never sets `pendingProposal` or calls `nemo_confirm_proposal_atomic`.
- **Financial Safety:** As-of `computeActualVerifiedBalance` prevents double-counting; savings reduce liquid cash without becoming consumption expenses; missing baselines return `insufficient_baseline`.

---

## 4. Automated Test Results

- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **142 passed, 0 failed, 6 skipped** (148 total; exit `0`; 6 skipped gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
- `npm --prefix backend run typecheck` & `build`: Passed (exit `0`).
- `npm --prefix backend test`: **24 passed, 0 failed, 4 skipped** (28 total; exit `0`; 4 skipped gated on `NEMO_BACKEND_PG_URL`).

---

## 5. Deployment & Android Release Status

- **Render (`https://nemo-nha3.onrender.com`):** Previously verified `200 OK` (`database.ok: true`), **but still running `d5df6a4`** (predates `2.9.9G` / `scenarioLlm.ts`).
- **Android APK (`android/app/build/outputs/apk/release/app-release.apk`):** Exists (`91,709,259` bytes, `2026-12-19 17:01:51`), **stale** relative to `2.9.9G` + Option 1. A fresh `.\gradlew.bat assembleRelease --no-daemon --console plain` is required.
- **Durable Build Config:** `plugins/withAndroidWindowsBuildPaths.js` is registered in `app.json`.

---

## 6. Recommended Safe Release Sequence

1. Stage only intended release files (exclude `.gradle-local/`, `supabase/.temp/`, and any `.env*`).
2. Commit and push to `origin/master`.
3. Wait for Render deploy and verify `GET https://nemo-nha3.onrender.com/health` (`200 OK`, `database.ok: true`).
4. Rebuild the standalone Android release APK and install on device/emulator.
5. Run the live conversational simulation walkthrough end-to-end.
