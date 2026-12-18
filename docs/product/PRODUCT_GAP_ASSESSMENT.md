# Nemo — Product-Wide Gap Assessment

**Date:** 2026-12-18  
**Baseline:** [PRODUCT_CONSTITUTION.md](file:///c:/Projects/Nemo/docs/product/PRODUCT_CONSTITUTION.md)  
**Audit Type:** Read-only repository-wide assessment (no application code, schemas, or runtime behavior modified).

---

## 1. Executive Summary

Nemo has a **strong architectural and safety foundation**: deterministic integer minor-unit finance calculations (`src/services/finance/financeEngine.ts`, `money.ts`), atomic PostgreSQL proposal execution (`nemo_confirm_proposal_atomic` in `006_atomic_proposal_confirmation.sql`), LangGraph TypeScript backend orchestration (`/v1/agent/turn`, `/v1/proposals/:messageId/outcome`), and a standalone Android release APK (`com.aadillang.Nemo`).

However, **significant verification, release-durability, and product-completeness gaps** remain before a trustworthy initial release:
1. **Unverified On-Device Offline Continuity:** Standalone APK launch is verified on `emulator-5554`, but interactive offline scenarios A–I remain **Blocked/Unverified** on-device (`docs/audits/2.7.7F.3A-standalone-offline-continuity-verification.md`).
2. **Ephemeral Android Build Fix:** The Windows `MAX_PATH` workaround (`buildStagingDirectory file("C:/n")` and `-DCMAKE_OBJECT_PATH_MAX=180` in `android/app/build.gradle`) lives in an untracked/gitignored `android/` directory and will be overwritten by `npx expo prebuild --clean`.
3. **Unencrypted Local Storage:** `AsyncStorage` continuity envelopes are unencrypted at rest on Android.
4. **Notification Intelligence Unimplemented:** `/v1/notifications/run` in `backend/src/app.ts` returns `501` (not implemented).
5. **Vision Capabilities Not Yet Built:** *What If?*, *Money Story*, *Goal Coach*, and *Nemo Watch* are not implemented in `src/`.

---

## 2. Scope & Audit Methodology

- **Evidence Separated:** Source code, automated unit/integration tests, PostgreSQL 16 integration tests, and Android emulator verification were evaluated separately.
- **No Code Changes:** Zero edits to `src/`, `backend/src/`, `supabase/`, or `package.json`.
- **Observed Test Baselines:**
  - `npx tsc --noEmit`: Passed (exit `0`).
  - `npm test`: **125 passed, 0 failed, 6 skipped** (131 total; 6 skipped are gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
  - `npm --prefix backend run typecheck`: Passed (exit `0`).
  - `npm --prefix backend test` (against disposable PostgreSQL 16 `nemo_pg_test`): **25 passed, 0 failed, 0 skipped** (4 live PostgreSQL 16 tests + 21 unit/mocked tests).

---

## 3. Five-Tab Experience Assessment

| Tab | Constitutional Role | Status | Key Findings |
| :--- | :--- | :--- | :--- |
| **Home** | Understand | **Implemented** (device offline UX unverified) | `HomeScreen.tsx` & `homePresentation.ts` separate verified available cash from projected allowance, render `BudgetRingChart`, category spending, recent transactions, and contextual Nemo insights. |
| **Activity** | Review | **Implemented** (device offline UX unverified) | `ActivityScreen.tsx` & `activityHelpers.ts` support nature-aware filtering (without misclassifying refunds or card repayments), date-grouped timeline, and `TransactionDetailModal` editing/deletion. |
| **Plan** | Plan | **Partially Implemented** | `PlanScreen.tsx` covers Budgets, Goals, and Accounts & Income via `SegmentedControl`. Forward-looking *What If?* scenario modeling and cashflow projections are **Missing**. |
| **Nemo** | Reason & Act | **Implemented** (live LLM/voice E2E unverified on release APK) | `NemoScreen.tsx`, `conversationGraph.ts`, `agentClient.ts`, and `useVoiceConversation.ts` support typed/voice input, reviewed transcripts, grounded responses, and approval-gated proposals. |
| **Profile** | Control | **Partially Implemented** | Supports auth, consent, and preferences; automated notification delivery (`/v1/notifications/run`) is **Missing** (`501`). |

---

## 4. Financial Correctness Findings

- **F-FIN-01 (Strength / Implemented):** `src/services/finance/financeEngine.ts` and `money.ts` use integer minor-unit arithmetic, separate expected vs. recorded income, handle refunds/partial refunds, internal transfers, credit-card repayments, and savings contributions without double-counting.
- **F-FIN-02 (Strength / Implemented):** `backend/` shares the deterministic finance engine rather than duplicating calculations.

---

## 5. AI & Backend Findings

- **F-AI-01 (Strength / Implemented & PG16-Verified):** `backend/src/agent/conversationGraph.ts` and `PostgresSaver` persist and resume interrupted conversation/onboarding state across independent instances, verified on PostgreSQL 16 (`backend/docs/audits/postgres-integration-verification-report.md`).
- **F-AI-02 (Strength / Implemented & PG16-Verified):** `nemo_confirm_proposal_atomic` enforces ownership, version matching, idempotency, concurrency, and RLS on PostgreSQL 16.
- **F-AI-03 (Missing / Low–Medium):** `POST /v1/notifications/run` in `backend/src/app.ts` returns `501` — Notification Intelligence (*Nemo Watch*) is not implemented.

---

## 6. Offline Continuity Findings

- **F-OFF-01 (Verification Gap / High):** Interactive on-device offline scenarios A–I remain **Unverified** on `emulator-5554` (`uiautomator dump` failed with `ERROR: could not get idle state.`, and no interactive Android UI driver is configured).
- **F-OFF-02 (Technical Debt / High):** `continuitySnapshotStorage.ts` stores continuity envelopes in `AsyncStorage` **unencrypted at rest**. Device-loss recovery is not guaranteed.
- **F-OFF-03 (Strength / Unit-Verified):** Envelope validation, account scoping, serialized writes (`updateQueues`), auth-epoch stale hydration protection (`runEpochGuardedHydration`), and unknown proposal outcome handling pass all automated unit tests.

---

## 7. Security & Release-Readiness Findings

- **F-SEC-01 (Technical Debt / High):** `android/app/build.gradle` contains `buildStagingDirectory file("C:/n")` and `-DCMAKE_OBJECT_PATH_MAX=180` in an untracked `android/` directory. Running `npx expo prebuild --clean` will overwrite this fix and re-break Windows release builds.
- **F-SEC-02 (Strength / Verified):** Backend enforces Supabase JWT verification, user-scoped thread isolation, and log redaction (`redactLogMeta`).
- **F-SEC-03 (Verification Gap / Medium):** Live two-user Supabase RLS/RPC suites (`test:rls`, `test:live-rpc`, `test:live-proposal`) were not re-run in this audit.

---

## 8. Evidence-Based Scorecard

| Dimension | Assessment | Summary |
| :--- | :--- | :--- |
| **1. Understand** | **Strong** | Clear separation of verified cash vs. projected allowance; grounded metrics. |
| **2. Reason** | **Strong (Backend-Verified)** | LangGraph + `PostgresSaver` + deterministic grounding; live device E2E pending. |
| **3. Plan** | **Adequate** | Budgets, goals, and accounts work; forward scenario/projection tools missing. |
| **4. Act** | **Strong** | Explicit approval, atomic RPC, idempotency, and read-only outcome lookup. |
| **5. Trust & Safety** | **Strong** | RLS, JWT isolation, explicit consent, and no silent auto-retries. |
| **6. Offline Continuity** | **Unverified on Device** | Automated safeguards pass; on-device scenarios A–I blocked; unencrypted `AsyncStorage`. |
| **7. UX Coherence** | **Strong** | Consistent Calm Intelligence tokens, 5-tab model, and reduced-motion support. |
| **8. Engineering Reliability** | **Strong** | Typechecks pass; 125 root unit tests + 25 backend tests (4 PG16) pass. |
| **9. Release Readiness** | **Conditional** | APK builds and launches, but `MAX_PATH` config is untracked and device offline QA is pending. |

---

## 9. Prioritised Roadmap

### P0 — Must Resolve Before Trustworthy Initial Release
1. **Persist Android `MAX_PATH` Fix in Expo Config Plugin**
   - *Problem:* `buildStagingDirectory` / `CMAKE_OBJECT_PATH_MAX` in `android/app/build.gradle` is lost on `expo prebuild --clean`.
   - *Outcome:* Reproducible Windows release builds after clean prebuild.
   - *Acceptance Criteria:* `npx expo prebuild --clean` followed by `assembleRelease` exits `0` without manual edits.
2. **Execute On-Device Offline Continuity Verification (Scenarios A–I)**
   - *Problem:* Offline continuity is only unit-tested, not verified on the release APK.
   - *Outcome:* Recorded pass/fail evidence for Scenarios A–I on `emulator-5554`.
   - *Acceptance Criteria:* All 9 scenarios executed via Maestro/Appium or manual QA checklist with screenshots/logs.

### P1 — Important Improvements to Core Product
3. **Encrypt Local Continuity Envelopes at Rest**
   - *Problem:* `AsyncStorage` is unencrypted on Android.
   - *Outcome:* Sensitive cached financial snapshots and drafts are encrypted at rest.
4. **Reconcile Outdated Audit/Architecture Docs**
   - *Problem:* Older milestone docs predate `PRODUCT_CONSTITUTION.md` and `2.7.7F.2A`/`2.7.7F.3A` findings.
   - *Outcome:* Single consistent documentation set.

### P2 — Meaningful Differentiation & Intelligence
5. **Deterministic *What If?* Scenario Modeling in Plan**
   - *Problem:* `PlanScreen` lacks forward-looking scenario simulation.
   - *Outcome:* Users can test deterministic budget/goal trade-offs explained by Nemo.

### P3 — Longer-Term Opportunities
6. **Notification Intelligence (*Nemo Watch*)** — Implement `/v1/notifications/run` (currently `501`).
7. **Money Story & Goal Coach** — Narrative summaries and proactive goal-pacing guidance.

---

## 10. Explicit Limitations of This Audit

- Read-only inspection; no runtime code was modified.
- Interactive on-device UI flows (Scenarios A–I) and live two-user Supabase suites were not executed in this milestone.
