# Nemo 2.9.10A — Complete Application Pipeline & System Architecture Audit

**Date:** 2026-12-19  
**Audit Type:** Read-only, repository-wide architecture audit (no source code, tests, dependencies, or schemas modified).

---

## 1. Executive Assessment

**Verdict: Architecture is fundamentally sound but needs targeted restructuring.**

Nemo's **core safety, financial determinism, and backend isolation** are strong: integer minor-unit calculations (`financeEngine.ts`, `money.ts`), atomic PostgreSQL proposal execution (`nemo_confirm_proposal_atomic`), Supabase JWT + RLS isolation, LangGraph `PostgresSaver` checkpointing, and a unified `sendNemoPrompt` conversation pipeline.

The main architectural debt is **horizontal file/context concentration on the frontend**: `workspaceActions.ts` (1,883 lines), `NemoStoreContext.tsx` (1,692 lines), `financeEngine.ts` (1,403 lines), and the primary screens (`OnboardingScreen.tsx` 1,233, `PlanScreen.tsx` 1,224, `NemoScreen.tsx` 1,113, `ActivityScreen.tsx` 958, `HomeScreen.tsx` 753).

---

## 2. System Architecture Diagram

```mermaid
flowchart LR
  UI["Expo RN Screens & Modals (Home, Activity, Plan, Nemo, Profile, SimulationWorkspaceModal)"]
  CTX["NemoStoreContext (1,692 lines)"]
  FIN["financeEngine.ts / money.ts / activeScenario.ts"]
  CONT["Continuity (AsyncStorage envelopes, drafts)"]
  SUPA["Supabase (Auth, Postgres, RLS, RPCs, Edge Functions)"]
  API["Hono + LangGraph Backend (Render)"]
  PG["PostgresSaver Checkpoints"]
  LLM["Gemini / Groq Adapters"]

  UI --> CTX
  CTX --> FIN
  CTX --> CONT
  CTX --> SUPA
  CTX --> API
  API --> PG
  API --> LLM
  API --> SUPA
```

---

## 3. Largest Source Files (Observed Line Counts)

| File | Lines | Architectural Note |
| :--- | ---: | :--- |
| `src/store/workspaceActions.ts` | 1,883 | Handles multiple financial/workspace workflows in one module. |
| `src/store/NemoStoreContext.tsx` | 1,692 | God context: auth, hydration, CRUD, chat, drafts, onboarding, nav, and `activeScenario`. |
| `src/services/finance/financeEngine.ts` | 1,403 | Pure & deterministic, but combines core ledger math, budgets, goals, insights, and 3 simulators. |
| `src/screens/OnboardingScreen.tsx` | 1,233 | Large screen combining step UI and flow orchestration. |
| `src/screens/PlanScreen.tsx` | 1,224 | Combines Budgets, Goals, Accounts, modals, and What If? panels. |
| `src/screens/NemoScreen.tsx` | 1,113 | Combines hero stage, chat timeline, voice review, and multiline composer. |
| `src/screens/ActivityScreen.tsx` | 958 | Combines filters, timeline grouping, draft UI, and statement import. |
| `src/services/supabase/repositories.ts` | 797 | Supabase data-access layer. |
| `src/screens/HomeScreen.tsx` | 753 | Dashboard + insights + `MoneyFlowSummary` + `BudgetRingChart`. |

---

## 4. Architecture Scorecard (1–5)

| Dimension | Score | Evidence / Weakness |
| :--- | :---: | :--- |
| **Frontend modularity** | **3 / 5** | Reusable components exist (`CompanionStage`, `BudgetRingChart`, `MoneyFlowSummary`), but screens and `NemoStoreContext` are oversized. |
| **Backend modularity** | **4 / 5** | Clean Hono + LangGraph + adapter separation (`app.ts`, `core.ts`, `conversationGraph.ts`, `scenarioLlm.ts`). |
| **AI architecture** | **4 / 5** | Single unified `sendNemoPrompt` → `/v1/agent/turn` pipeline; strict JSON validation on `scenarioLlm.ts`. |
| **Financial domain separation** | **4 / 5** | Pure minor-unit math shared between mobile and backend; `financeEngine.ts` should be split by subdomain when it grows further. |
| **Data & persistence design** | **4 / 5** | Clear separation of canonical Supabase records, local drafts, and ephemeral `activeScenario`. |
| **Security & isolation** | **4 / 5** | Supabase JWT + RLS, auth-epoch stale guards, atomic proposal RPC, explicit approval boundaries. Weakness: `AsyncStorage` is unencrypted at rest. |
| **Offline architecture** | **3 / 5** | Strong unit-tested envelope/draft logic, but on-device scenarios A–I remain unverified. |
| **Cross-layer coupling** | **3 / 5** | `NemoStoreContext` centralizes too many unrelated slices (auth, UI tab state, drafts, scenarios). |
| **Testability** | **4 / 5** | `142/148` root unit tests pass + `24/28` backend tests pass (4 PG16 tests verified earlier). |
| **Extensibility** | **4 / 5** | Pure finance functions and optional `scenarioContext` make adding new capabilities straightforward. |
| **Maintainability** | **3 / 5** | Several 1,000+ line files raise cognitive load for edits. |
| **Operational reliability** | **4 / 5** | Render `/health` verified `200 OK` (`database.ok: true`); free-tier cold starts (~20–30s) and `d5df6a4` lag remain. |

---

## 5. Prioritized Findings & Incremental Roadmap

- **P0 (Operational / Verification):** Commit & push `2.9.5A`–`2.9.9I` to `origin/master` so Render deploys `2.9.9G` (`scenarioLlm.ts`), rebuild APK, and complete on-device E2E + offline continuity verification.
- **P1 (Security):** Encrypt local `AsyncStorage` continuity envelopes at rest.
- **P2 (Maintainability):** Split `financeEngine.ts` (core ledger vs. simulators), `PlanScreen.tsx` (section subcomponents), and `NemoStoreContext.tsx` (separate `activeScenario` / draft slice) incrementally as those areas are touched.
- **P3 (Future Capabilities):** Implement `/v1/notifications/run` (*Nemo Watch*, currently `501`), additional What If? scenarios, and emergency-fund depletion coupling.
