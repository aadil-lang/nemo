# Nemo Backend Architecture & Persistence Foundation (Milestone 2.6B)

## 1. Architecture Overview

The `backend/` directory hosts Nemo's lightweight TypeScript Node.js service built on **Hono** (`@hono/node-server`) and **LangGraph JS** (`@langchain/langgraph`, `@langchain/langgraph-checkpoint-postgres`).

- **Shared Financial Domain (Zero Duplication):** `backend/tsconfig.json` compiles directly against `src/types/domain.ts`, `src/services/finance/*`, `src/services/globalisation/locale.ts`, and `src/services/ai/agentContracts.ts`. Financial calculations and currency precision rules are never copied or rewritten.
- **Current Milestone Scope:** Implements service bootstrap, strict environment validation, `/health`, cryptographic Supabase JWT verification, privileged internal cron auth, PostgreSQL pooling, LangGraph `PostgresSaver` setup, `public.ai_messages` / `public.ai_action_audit` persistence, typed API/proposal contracts, and the compiled 2.6C conversation workflow. `/v1/agent/turn` authenticates, derives a user-scoped server thread, retrieves consent-gated user context, answers deterministic Available-to-Spend questions, creates pending proposals for all five mutation types, persists them before `interrupt()`, and resumes approval/rejection through the same compiled graph. Financial confirmation remains exclusively behind `nemo_confirm_proposal_atomic`. Notification intelligence remains a `501` placeholder for Milestone 2.6E.

---

## 2. Local Development Instructions

```bash
# 1. Install backend dependencies
npm --prefix backend install

# 2. Configure environment variables
cp backend/.env.example backend/.env
# Fill in SUPABASE_URL, SUPABASE_ANON_KEY, DATABASE_URL, INTERNAL_CRON_SECRET

# 3. Typecheck and run backend tests
npm --prefix backend run typecheck
npm --prefix backend test

# 4. Run development server
npm --prefix backend run dev
```

To run the live PostgreSQL `PostgresSaver` checkpoint test against a disposable local PostgreSQL database:

```bash
NEMO_BACKEND_PG_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres npm --prefix backend test
```

---

## 3. Environment Variable Reference

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `PORT` | No | `4000` | HTTP server port |
| `NODE_ENV` | No | `development` | `development` \| `test` \| `production` |
| `SUPABASE_URL` | Yes | — | Supabase project URL (used for JWKS discovery) |
| `SUPABASE_ANON_KEY` | Yes | — | Supabase anon key |
| `SUPABASE_JWT_ISSUER` | No | `${SUPABASE_URL}/auth/v1` | Expected JWT `iss` claim |
| `DATABASE_URL` | Yes | — | Pooled PostgreSQL connection string for `PostgresSaver` |
| `INTERNAL_CRON_SECRET` | Yes | — | Min 16-char shared secret for `/v1/notifications/run` |
| `ALLOWED_ORIGINS` | No | `http://localhost:8081,http://localhost:19006` | Comma-separated CORS whitelist |
| `PG_POOL_MAX` | No | `10` | Max pool connections |
| `PG_IDLE_TIMEOUT_MS` | No | `30000` | Idle connection timeout |
| `PG_CONNECT_TIMEOUT_MS` | No | `5000` | Connection acquisition timeout |
| `REQUEST_BODY_LIMIT_BYTES` | No | `65536` | Max request payload size (`413` above limit) |

Startup fails explicitly via `ConfigValidationError` if any required variable is missing or malformed, without logging secret values.

---

## 4. Database, Checkpointer & Graph-State Versioning

- **Pool Configuration (`backend/src/db/pool.ts`):** Uses a single shared `pg.Pool` with configurable `max`, `idleTimeoutMillis`, `connectionTimeoutMillis`, and TLS for non-local databases.
- **LangGraph Checkpointer (`backend/src/db/checkpointer.ts`):** Uses `new PostgresSaver(pool)` and runs `await checkpointer.setup()` on startup. LangGraph's internal checkpoint tables are never hand-edited.
- **Conversation Graph (`backend/src/agent/conversationGraph.ts`):** Uses LangGraph `1.8.1` `StateGraph`, `interrupt`, `Command({ resume })`, and `compile({ checkpointer })`. The workflow is `understand_and_respond → approval_gate → end`; approval and rejection resume the interrupted gate, while direct confirmation recovery uses the persisted thread checkpoint and the exact proposal identifiers. Revision uses a server-directed graph update and `reviseProposalVersion`.
- **Minimal Checkpoint State Policy:** Checkpoints store only minimal thread metadata, bounded message references, and pending proposal IDs/versions—never bank statement PDFs, raw audio bytes, or credentials.
- **Graph-State Versioning Strategy:** `NEMO_GRAPH_STATE_VERSION` (`2026-12-17.v1`) is embedded in `/health` and future `AgentTurnResponse` payloads. When incompatible state shapes are introduced, a new `thread_id` suffix or version bump starts a fresh checkpoint thread while `public.ai_messages` preserves user-visible conversation history.

---

## 5. Authentication & Security Boundaries

- **Supabase JWT Verification (`backend/src/middleware/auth.ts`):** Verifies `Authorization: Bearer <jwt>` cryptographically via `jose` against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`, validating `iss`, `exp`, and `sub`. `userId` is derived strictly from `payload.sub`; any `userId` in the request body is ignored.
- **User-Scoped Thread Isolation:** `buildUserScopedThreadId(userId, threadKey)` prefixes all LangGraph `thread_id`s with `${userId}:`.
- **Durable Approval:** Proposal messages are written to `ai_messages` before the graph enters `approval_gate`. The interrupt payload contains only the persisted assistant message ID, proposal ID, and version. Resumption is performed with `Command({ resume: { decision: 'approve' | 'reject' } })`; the graph cannot treat the interrupt itself as authorization. Approval retries after a completed checkpoint recover through the same exact-identity atomic RPC, which returns `already_confirmed` idempotently.
- **Internal Route Isolation:** `/v1/notifications/run` is protected by `requireInternalCronAuth` (`crypto.timingSafeEqual` on `x-internal-cron-secret`). Ordinary authenticated mobile users receive `403 Forbidden`.
- **Proposal & Audit Boundaries (`src/services/ai/agentContracts.ts`, `supabase/migrations/006_atomic_proposal_confirmation.sql`):**
  - A LangGraph interrupt is never financial authorization.
  - `validateProposalApproval` verifies `proposal.userId === authenticatedUserId`, `proposal.version === expectedVersion`, and `status === 'pending_confirmation'`.
  - Editing a proposal via `reviseProposalVersion` increments `version` and resets `status` to `'pending_confirmation'`, invalidating prior approval.
  - **Authoritative Atomic Confirmation Boundary (`nemo_confirm_proposal_atomic`):**
    1. Derives `user_id` exclusively from `auth.uid()` (`SECURITY INVOKER` + RLS).
    2. Locks the persisted `ai_messages` row (`FOR UPDATE`) and checks `ai_proposal_executions` (`PRIMARY KEY (user_id, proposal_id)`).
    3. Verifies exact `proposalId`, `proposal.version === p_expected_version`, and `status === 'pending_confirmation'`.
    4. Executes all 5 supported `ProposedMutationType`s (`create_expense`, `create_income`, `create_budget`, `create_savings_goal`, `contribute_savings_goal`) using deterministic entity/audit UUIDs derived from `(user_id, proposal_id, version)` and `nemo_add_transaction_atomic` where transactions apply.
    5. Marks `ai_messages.proposal.status = 'confirmed'`, inserts the immutable `ai_action_audit` row (`user_confirmed = true`), and inserts `ai_proposal_executions` inside **one PostgreSQL transaction** (full rollback on any failure).
    6. Retries or concurrent requests for the same `(user_id, proposal_id, version)` return `outcome: 'already_confirmed'` with the same `resultEntityId` without creating duplicate mutations.
  - **Deployment Status & Verification:**
    - Migration [006_atomic_proposal_confirmation.sql](file:///c:/Projects/Nemo/supabase/migrations/006_atomic_proposal_confirmation.sql) is **deployed** to Supabase project `whkjvbptimixohkoggdq`.
    - Verified both locally on PostgreSQL 16 (`backend/tests/proposalConfirmation.pg.test.ts`) and live on Supabase (`npm run test:live-proposal`) across all 6 execution paths (`create_expense`, `create_income`, `create_budget` create/update, `create_savings_goal`, `contribute_savings_goal` with & without `accountId`), retry idempotency, concurrent `Promise.all` confirmation, ownership, stale version, cancelled proposal, and `ai_proposal_executions` / `ai_action_audit` immutability.

---

## 6. API Contracts (`src/services/ai/agentContracts.ts`)

- **`POST /v1/agent/turn`** (Auth: Supabase JWT):
  - Request: `{ threadId, message, mode: 'onboarding' | 'companion', action?: 'turn' | 'approve_proposal' | 'reject_proposal' | 'revise_proposal', approval?, revision?, languageHint?, onboardingDraft? }`
  - Response: `{ threadId, graphVersion, replyText, nemoState, followUpSuggestions, groundedFacts, pendingProposal?, extractedOnboardingPatch?, interruptedForApproval, executionOutcome? }`

The mobile store uses `src/services/ai/agentClient.ts` when `EXPO_PUBLIC_NEMO_BACKEND_URL` is configured and the session is authenticated. Typed messages and reviewed voice transcripts both enter `sendNemoPrompt`, so they share the same `/v1/agent/turn` graph path. Proposal approval and rejection use the corresponding explicit graph actions; local mode retains the existing deterministic/local persistence fallback. Existing native recording, transcript review, speech playback, five-tab navigation, Nemo character states, and Calm Intelligence UI are unchanged.
- **`POST /v1/notifications/run`** (Auth: `x-internal-cron-secret`; returns `501` until Milestone 2.6E):
  - Request: `{ trigger: 'scheduled_daily' | 'scheduled_weekly' | 'event', targetUserId?, eventType?, idempotencyKey }`
  - Response: `{ runId, evaluatedUsers, notificationsQueued, suppressedDuplicates }`

---

## 7. Deployment Requirements & Known Limitations

### PostgreSQL checkpoint recovery evidence

Verified on 2026-12-17 against a fresh disposable PostgreSQL 16 Docker container (`nemo-pg-test`, localhost only; no production data):

1. Instance A / PostgresSaver A initialized the checkpoint schema and generated a pending expense proposal.
2. The proposal was persisted to `ai_messages`; the compiled graph entered `approval_gate` and an interrupted checkpoint was retrieved from PostgreSQL.
3. Instance A was represented by pool/checkpointer A being released; instance B used a separate pool/checkpointer B against the same database.
4. Instance B recovered the interrupted state and preserved the exact proposal ID and version.
5. `Command({ resume: { decision: 'approve' } })` completed the workflow.
6. The atomic RPC integration suite verified `confirmed` followed by `already_confirmed` on retry, concurrent confirmation yielding one `confirmed` and one `already_confirmed`, and a single financial mutation.

The compiled-graph recovery test uses an injected persistence seam for the financial confirmation call so checkpoint recovery is isolated and deterministic. The real `nemo_confirm_proposal_atomic` execution, rollback, RLS, concurrency, and idempotency behavior is verified separately by `proposalConfirmation.pg.test.ts` against the same disposable PostgreSQL 16 environment. No live Supabase or production database was used.

- **Hosting:** Deploy `backend/` to a Node 20/22 container runtime (e.g., Cloud Run, Fly.io, or Railway) with Supabase Session/Transaction Pooler `DATABASE_URL`.
- **Local vs. Live Verification:**
  - Verified locally: backend config validation, `jose` ES256 JWT verification, internal secret auth, CORS, body size limits, log redaction, Core Agent proposal/analysis behavior, compiled graph interrupt/resume with `MemorySaver`, `ai_messages`/`ai_action_audit` mappers, proposal version/ownership contracts, and auth-epoch hydration isolation.
  - Verified against disposable PostgreSQL 16: PostgresSaver schema setup, checkpoint creation, interrupted-state retrieval, proposal ID/version preservation, recovery through separate pools/checkpointers, approval completion, rejection, atomic RPC idempotency/concurrency, RLS ownership, rollback, and repository fallback behavior.
  - Requires live Supabase: two-user RLS/proposal tests (`npm run test:rls`, `npm run test:live-proposal`).

### Final 2.6C evaluation status

Deterministic backend evaluation coverage includes financial questions, consent denial, missing amount clarification, all five pending proposal types, prompt-injection attempts, no-mutation-before-approval, PostgreSQL interruption recovery, rejection, versioning, and atomic idempotency. Mobile integration is statically wired and covered by existing voice/store tests; Expo emulator or physical-device execution and live backend endpoint verification require a configured `EXPO_PUBLIC_NEMO_BACKEND_URL`, authenticated Supabase session, and deployed backend. Conversational onboarding and Notification Intelligence remain intentionally out of scope.
