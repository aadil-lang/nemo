# Nemo 2.9.9G — Real Conversational Simulation Integration Report

**Date:** 2026-12-19  
**Baseline:** [NEMO_2_9_9F_ACCEPTANCE_REPORT.md](file:///c:/Projects/Nemo/docs/product/NEMO_2_9_9F_ACCEPTANCE_REPORT.md)

---

## 1. Files Changed

- **Created:** `backend/src/agent/scenarioLlm.ts` — `buildScenarioPrompt`, `parseScenarioLlmOutput` (strict JSON & field/range validator), `createGroqScenarioAdapter`, and `createGeminiScenarioAdapter` reusing existing provider config, `fetch`, and `AbortController` timeout pattern (zero new dependencies).
- **Modified:** `backend/src/agent/core.ts` — added optional `scenarioLlm?: ScenarioLlmAdapter` on `AgentCoreDependencies` and routed `request.scenarioContext` turns through `deps.scenarioLlm.respond(...)` when configured (never sets `pendingProposal` or `interruptedForApproval: true`).
- **Modified:** `backend/src/index.ts` — instantiated `scenarioLlm` from existing `env.onboardingProvider` (`groq` / `gemini`) and passed it into `buildConversationGraph`.
- **Created:** `backend/tests/scenarioLlm.test.ts` — 3 focused tests covering valid reply, valid structured proposal, malformed/unsupported/out-of-range rejection, and prompt grounding.
- **Created:** `docs/product/NEMO_2_9_9G_IMPLEMENTATION_REPORT.md` — this report.

---

## 2. Safety & Architecture Guarantees

- Reuses existing `runAgentTurn`, `buildConversationGraph`, user-scoped threads, and `saveMessage` persistence.
- `parseScenarioLlmOutput` treats all LLM output as untrusted: rejects unknown keys, invalid types, negative numbers, and `months` outside `1..24`, and always stamps `proposalId`, `scenarioId`, and `baseVersion` server-side from the request context.
- Frontend independently validates `scenarioProposal` via `validateScenarioProposal` before showing **Apply Change** / **Dismiss**.
- Ordinary non-simulation conversations remain completely unchanged.

---

## 3. Evidence Separation

- **Automated Tests:** See completion summary (root `npx tsc --noEmit` + `npm test`; backend `typecheck`, `build`, `test`).
- **Live Render Deployment:** Not yet deployed (`origin/master` still at `d5df6a4`). Commit, push, and Render redeploy are required before live `/v1/agent/turn` LLM testing.
- **Device Verification:** Pending rebuild + deploy.
