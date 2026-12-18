# Backend PostgreSQL 16 Integration Verification Report

**Date:** 2026-12-18  
**Scope:** Gated backend integration tests (`NEMO_BACKEND_PG_URL`) against a disposable local PostgreSQL 16 instance.

---

## 1. Environment & Version Details

- **Operating System:** Windows
- **Backend Package:** `nemo-backend@1.0.0` (`backend/package.json`)
- **PostgreSQL Instance:** Disposable local Docker container `nemo-pg-dev` (`postgres:16-alpine`), database `nemo_pg_test`
- **PostgreSQL Version:** `PostgreSQL 16.16 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit`
- **Live Supabase:** Not used (per task constraints).

---

## 2. Commands Executed (Secrets Redacted)

1. **Backend Typecheck:**
   ```powershell
   npm --prefix backend run typecheck
   ```
   - **Exit Code:** `0`

2. **Disposable Database Bootstrap:**
   ```powershell
   docker exec nemo-pg-dev psql -U postgres -c "DROP DATABASE IF EXISTS nemo_pg_test;" -c "CREATE DATABASE nemo_pg_test;"
   ```
   - **Exit Code:** `0`

3. **Backend Test Suite with PostgreSQL Integration Enabled:**
   ```powershell
   $env:NEMO_BACKEND_PG_URL = "postgresql://<user>:<redacted>@127.0.0.1:55434/nemo_pg_test"; npm --prefix backend test
   ```
   - **Exit Code:** `0`

---

## 3. Test Results Summary

- **Total Tests:** `25`
- **Passed:** `25`
- **Failed:** `0`
- **Skipped:** `0`
- **Exit Code:** `0`

### A. Tests That Genuinely Exercised PostgreSQL 16 (4 tests)

1. `LangGraph PostgresSaver persists, isolates, and resumes interrupted workflows across separate pool instances` (`backend/tests/backendFoundation.test.ts`) — **PASS** (`214.16ms`)
2. `PostgresSaver recovers the compiled conversation interrupt across independent instances` (`backend/tests/conversationGraph.pg.test.ts`) — **PASS** (`166.90ms`)
3. `PostgresSaver recovers onboarding state across independent graph instances without duplicate extraction` (`backend/tests/conversationGraph.pg.test.ts`) — **PASS** (`191.31ms`)
4. `nemo_confirm_proposal_atomic enforces atomicity, idempotency, concurrency, and RLS on PostgreSQL 16` (`backend/tests/proposalConfirmation.pg.test.ts`) — **PASS** (`459.35ms`)

### B. Unit / Mocked Tests (21 tests)

- `Core Agent` unit tests (4 tests) — **PASS**
- `parseBackendEnv` & `redactLogMeta` (2 tests) — **PASS**
- `JWT verification, user isolation, internal cron auth, health, and body limits` (1 test) — **PASS**
- `proposal outcome endpoint is authenticated, read-only, and scoped to the verified JWT user` (1 test) — **PASS**
- `compiled conversation graph` & `onboarding` in-memory/mocked tests (6 tests) — **PASS**
- `Gemini adapter` tests (4 tests) — **PASS**
- `Groq adapter` tests (3 tests) — **PASS**

---

## 4. Verified Behaviors

- **Checkpoint Persistence Across Separate Instances:** Verified via `PostgresSaver` setup, thread state persistence, and restoration across independent pool/graph instances.
- **Interrupted Proposal Recovery (ID & Version):** Verified that `PostgresSaver` recovers compiled conversation interrupts and onboarding state across independent instances without duplicate extraction.
- **Authenticated User Isolation & RLS:** Verified via `PostgresSaver` thread isolation and `nemo_confirm_proposal_atomic` RLS enforcement on PostgreSQL 16.
- **Atomic Proposal Execution, Idempotency, Concurrency & Rollback:** Verified via `nemo_confirm_proposal_atomic` on PostgreSQL 16 (`proposalConfirmation.pg.test.ts`).

---

## 5. Limitations & Notes

- Running `proposalConfirmation.pg.test.ts` against the pre-existing `postgres` database in `nemo-pg-dev` initially failed because `001_initial_schema.sql` had already been applied there (`policy "user_profiles_select_own" for table "user_profiles" already exists`). Creating a fresh disposable database (`nemo_pg_test`) resolved this cleanly without modifying any application or test code.
- Live Supabase integration suites (`test:rls`, `test:live-proposal`, `test:live-rpc`) were not run in this task per instructions.
