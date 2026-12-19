# Nemo 2.9.9D — Conversational Simulation Integration: Architecture & Readiness Audit

**Date:** 2026-12-19  
**Audit Type:** Read-only architecture and integration audit (no code, tests, dependencies, or backend modified).  
**Primary Sources Inspected:** `src/services/ai/agentContracts.ts`, `backend/src/agent/conversationGraph.ts`, `src/services/finance/activeScenario.ts`, `src/components/SimulationWorkspaceModal.tsx`, `src/store/NemoStoreContext.tsx`.

---

## 1. Executive Verdict

**Verdict: Ready for Implementation**

Adding genuine LLM-powered, scenario-aware conversation inside `SimulationWorkspaceModal` requires **no new agent, no new database schema, no new LangGraph subgraph, and no second message store**. An optional, backward-compatible `scenarioContext` field on `AgentTurnRequest` and an optional `scenarioProposal` field on `AgentTurnResponse` let the existing `/v1/agent/turn` endpoint and `understand_and_respond` node ground replies in the live deterministic simulation while keeping all calculations and mutations strictly gated on the client.

---

## 2. Current Frontend & Backend Architecture

- **Frontend Contracts (`src/services/ai/agentContracts.ts`):** `AgentTurnRequest` already supports optional `threadId`, `entryPoint`, `action`, `clientMessageId`, `message`, `mode`, `approval`, and `revision`.
- **LangGraph Flow (`backend/src/agent/conversationGraph.ts`):** `ConversationState` stores `userId`, `request`, `response`, `executionOutcome`, `onboardingState`, and `onboardingConflict`. Node `understand_and_respond` calls `runAgentTurn(state.request, state.userId, deps)`.
- **Simulation State (`src/services/finance/activeScenario.ts`):** Pure, versioned `ActiveScenarioState` with `updateActiveScenarioAssumptions(current, expectedVersion, patch)`, `deriveActiveScenarioResult`, and `buildScenarioConversationContext`.
- **Current Gap:** `SimulationWorkspaceModal.tsx`'s bottom sheet uses `parseConversationalScenarioProposal` (local regex) instead of calling `/v1/agent/turn`.

---

## 3. Proposed Minimal Contracts (Backward-Compatible)

### Request Addition (`AgentTurnRequest.scenarioContext?`)
```ts
export interface ScenarioContextPayload {
  scenarioId: string;
  scenarioType: 'cash_flow';
  version: number;
  assumptions: ActiveScenarioAssumptions;
  resultSummary: {
    status: 'projected' | 'insufficient_baseline' | 'invalid_input' | 'overflow';
    endingCash: number | null;
    hasProjectedShortfall: boolean;
    firstShortfallMonth: number | null;
    disclosure: string;
  };
}
```

### Response Addition (`AgentTurnResponse.scenarioProposal?`)
```ts
export interface ScenarioProposalPayload {
  proposalId: string;
  scenarioId: string;
  baseVersion: number;
  label: string;
  patch: ScenarioAssumptionPatch;
  explanation: string;
}
```
- **Crucial separation:** `scenarioProposal` is **never** a financial `pendingProposal` and **never** invokes `nemo_confirm_proposal_atomic`.

---

## 4. Strict Financial & Validation Boundaries

| Responsibility | Owner |
| :--- | :--- |
| Understand intent & explain trade-offs | LLM (grounded in `scenarioContext`) |
| Propose hypothetical assumption changes | LLM (`scenarioProposal`) |
| Validate fields, ranges & `baseVersion` | Frontend (`updateActiveScenarioAssumptions`) |
| Confirm or dismiss proposal | User (explicit `Apply Change` / `Dismiss`) |
| Calculate authoritative projections | Deterministic `simulateMonthlyCashFlow` |
| Persist canonical financial records | Existing approved RPC workflows only |

---

## 5. Thread Continuity & Stale-Response Handling

- **Thread reuse:** Use the existing user-scoped conversation thread (`resolveUserScopedThreadId`) — do not create a new store.
- **Transient context:** Keep `scenarioContext` in the request (do **not** persist hypothetical scenario state in Supabase tables).
- **Version & staleness guard:** Before displaying or applying `scenarioProposal`, check:
  1. `proposal.scenarioId === activeScenario.scenarioId`
  2. `proposal.baseVersion === activeScenario.version`
  3. Active `session?.userId` and modal visibility still match.
  - Otherwise discard silently or show a calm *"The simulation changed while Nemo was replying"* notice.
- **Backend failure / timeout:** Preserve the last valid deterministic chart/projection and fall back gracefully to local `parseConversationalScenarioProposal` or a clear retry notice without auto-replaying the request.

---

## 6. Files Likely to Change in `2.9.9E`

1. `src/services/ai/agentContracts.ts` — optional `scenarioContext?` and `scenarioProposal?`.
2. `backend/src/agent/core.ts` — inject concise scenario-context block into system prompt when `request.scenarioContext` is present; validate/strip unsupported fields on returned `scenarioProposal`.
3. `src/components/SimulationWorkspaceModal.tsx` — wire bottom-sheet submit to existing `/v1/agent/turn` client helper with version/stale guards and fallback error handling.
4. Focused unit/integration tests for serialization, unsupported-field rejection, stale-version rejection, timeout handling, and deterministic recalculation.

---

## 7. Recommended Implementation Sequence

1. **2.9.9E:** Add optional `scenarioContext?` / `scenarioProposal?` contracts, backend prompt grounding + strict proposal schema validation, and wire `SimulationWorkspaceModal`'s bottom sheet to `/v1/agent/turn` with stale-version & timeout guards.
2. **2.9.9F:** Run full device QA (emulator + physical phone) covering live Render `/v1/agent/turn` scenario conversations, `Apply Change` / `Dismiss`, and `Continue in Nemo Chat →`.
