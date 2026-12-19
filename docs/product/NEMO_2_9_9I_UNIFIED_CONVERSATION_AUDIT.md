# Nemo 2.9.9I — Unified Conversation Architecture Acceptance Audit

**Date:** 2026-12-19  
**Audit Type:** Read-only implementation and acceptance audit (no source code, tests, dependencies, or schemas modified).  
**Baseline:** `2.9.9G` + Option 1 (`sendNemoPrompt` unification).

---

## 1. Classification Summary

| Area | Verdict | Evidence |
| :--- | :--- | :--- |
| **Shared request pipeline** | **PASS** | Both `NemoScreen` and `SimulationWorkspaceModal` call `sendNemoPrompt` in `src/store/NemoStoreContext.tsx` → `postAgentTurn` → `/v1/agent/turn`. |
| **Shared thread identity** | **PASS** | Both pass `threadId: 'default'`, resolved server-side via `resolveUserScopedThreadId(auth.userId, request.threadId)` to `${userId}:default`. |
| **Shared message history** | **PASS** | Both read and append to the exact same `workspace.chatMessages` array (deduplicated by `id`). |
| **Persistence continuity** | **PASS WITH LIMITATIONS** | `insertAiMessageRow` and backend `deps.persistence.saveMessage` persist to the same `ai_messages` table. Live Supabase/Render end-to-end test not yet executed (Render still on `d5df6a4`). |
| **Scenario context isolation** | **PASS** | `scenarioContext` is optional and request-scoped; normal chat never sends stale `scenarioContext`; closing the modal does not clear `workspace.chatMessages`. |
| **Proposal lifecycle** | **PASS** | `scenarioProposal` is validated server-side (`parseScenarioLlmOutput`) and client-side (`validateScenarioProposal`), requires explicit **Apply Change** / **Dismiss**, never sets `pendingProposal`, and never invokes `nemo_confirm_proposal_atomic`. |
| **Authentication & concurrency safety** | **PASS** | Shares `refreshSession`, `coordinator.isEpochAndUserCurrent(epoch, userId)`, `clientMessageId` idempotency, and modal `scenarioId` / `version` / `userId` / `isOpen` stale-response checks. |
| **End-to-end live journey (Steps 1–12)** | **NOT VERIFIED (Live/Device)** | Source and unit tests verified; live Render deploy (`2.9.9G` + Option 1) and emulator/physical-device walkthrough remain pending. |

---

## 2. Automated Verification Results

- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **142 passed, 0 failed, 6 skipped** (148 total; exit `0`; 6 skipped gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
- `npm --prefix backend run typecheck`: Passed (exit `0`).
- `npm --prefix backend run build`: Passed (exit `0`).
- `npm --prefix backend test`: **24 passed, 0 failed, 4 skipped** (28 total; exit `0`; 4 skipped gated on `NEMO_BACKEND_PG_URL`).

---

## 3. Final Verdict

**2. Unified architecture verified with specific limitations.**

- **Verified in source & automated tests:** Normal Nemo chat and Simulation Workspace are two interfaces into **one continuous conversation** (`sendNemoPrompt`, `threadId: 'default'`, `workspace.chatMessages`, `ai_messages`).
- **Remaining limitations:**
  1. Render is still running commit `d5df6a4` (needs commit, push, and redeploy of `2.9.9G` + Option 1).
  2. Live 12-step end-to-end walkthrough on `emulator-5554` / physical Android device has not yet been executed.
