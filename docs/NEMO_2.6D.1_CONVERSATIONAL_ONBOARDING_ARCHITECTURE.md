# Nemo 2.6D.1 — Conversational Onboarding Architecture

Status: architecture and inspection milestone only. No workflow, UI redesign, dependency, or database migration is introduced by this document.

## 1. Findings from the existing implementation

### Current mobile onboarding

`src/screens/OnboardingScreen.tsx` is a fixed, ordered wizard. The current step is rendered from `workspace.onboarding.currentStep`; each step has a fixed prompt, a fixed form/card, and explicit Back, Skip, Save & Continue, or completion actions.

The current ordered keys are:

1. `welcome`
2. `financial_context_consent`
3. `personal_details`
4. `employment_income`
5. `regular_expenses`
6. `savings_debts`
7. `goals_challenges`
8. `statement_upload`
9. `profile_review`

The consent step was added to the existing wizard before this milestone. It is an explicit UI action and is separate from proposal approval. `ProfileScreen` remains the place where consent can be reviewed or withdrawn.

`src/services/onboarding/onboardingHelpers.ts` owns the ordered step list, fixed copy, progress calculation, review rows, and the existing financial-processing consent check. `src/types/domain.ts` defines `OnboardingState` and the existing profile fields. These types and fields must remain compatible with completed workspaces.

### Current persistence and authentication

There is one mobile workspace coordinator in `src/store/workspaceController.ts` and `src/store/NemoStoreContext.tsx`. Supabase users hydrate from `public.user_profiles` and the user-owned financial tables. Local mode uses user-keyed `AsyncStorage` only when Supabase is not configured.

For authenticated users:

- Committed profile fields and onboarding progress are written through `upsertUserProfileRow`.
- `user_profiles.onboarding_state` stores the existing wizard state.
- Consent is stored in `user_profiles.consent_financial_processing`, `consent_ai_context`, `consent_statement_parsing`, `consent_version`, and `consented_at`.
- RLS uses `auth.uid() = user_profiles.id`; the client cannot select or update another user's profile.
- Auth epochs discard hydration results that finish after logout or account switching.
- Profile hydration and profile mutations are serialized by the profile queue so a late read does not overwrite a completed write.

The authoritative source for persisted consent and committed profile data is therefore `public.user_profiles`, accessed through the authenticated Supabase client. A future conversational flow must not create a second consent or profile store.

### Current backend graph and API

`backend/src/agent/conversationGraph.ts` currently compiles one graph with:

```text
START → understand_and_respond → approval_gate? → END
                 └──────────────→ END
```

The graph state currently contains `userId`, the complete `AgentTurnRequest`, a response, and an execution outcome. `runAgentTurn` in `backend/src/agent/core.ts` performs deterministic intent handling, financial context use, proposal creation, and response persistence. The current `mode: 'onboarding'` request field and `onboardingDraft` field are contract placeholders; they do not yet cause adaptive onboarding behavior.

`backend/src/agent/supabaseAdapter.ts` retrieves the authenticated user's profile and financial records with the JWT-bound Supabase client. It rejects financial-context retrieval when `consent_ai_context` is false. Proposal execution remains exclusively delegated to `nemo_confirm_proposal_atomic`.

`backend/src/index.ts` derives the thread from the verified JWT subject, compiles the graph with the shared PostgreSQL checkpointer, and routes approval/rejection through the persisted thread. `buildUserScopedThreadId` prevents a client-supplied thread key from escaping the authenticated user's namespace.

### Current durable records

- `public.ai_messages` stores user-visible assistant/user conversation records and proposal JSON, protected by user-level RLS.
- LangGraph `PostgresSaver` stores graph checkpoints in its own internal tables and is initialized with `setup()` at backend startup.
- Checkpoints are scoped by a server-derived `thread_id`; raw credentials, PDFs, and audio are not checkpoint state.
- Existing migrations include the profile/onboarding JSONB column and the RLS policies. No onboarding-specific migration is required for the architecture described here.

### Existing tests and migration history

The current tests cover fixed-step onboarding helpers, profile/workspace persistence, auth-epoch races, consent denial, consent persistence/withdrawal, Supabase RLS isolation, graph interrupt/recovery, proposal versioning, and atomic confirmation. The migration history establishes `user_profiles` and `onboarding_state` in migration 001; later migrations add financial rules and atomic proposal confirmation, not conversational onboarding.

## 2. Architectural decision

Conversational onboarding should be a distinct workflow entry point inside the existing unified LangGraph system, sharing the same backend process, PostgreSQL pool, `PostgresSaver`, authentication middleware, persistence adapters, and financial safety boundaries.

It should not be a second onboarding service and should not be a peer agent or multi-agent swarm.

The implementation shape should be:

```text
one backend process
  └── one compiled LangGraph system / shared checkpointer
        ├── companion conversation entry point
        └── onboarding conversation entry point
              └── onboarding subgraph nodes
```

The onboarding branch may be composed as a subgraph for maintainability, but it must use the same graph package, request authentication, checkpoint database, and user-scoped thread policy. This preserves one operational lifecycle while keeping onboarding-specific state transitions separate from companion proposal execution.

### Why an entry point plus subgraph

- A branch based on an explicit `entryPoint` or `mode` makes the lifecycle visible and prevents onboarding turns from accidentally entering the companion approval gate.
- A subgraph gives onboarding its own state and node responsibilities without introducing another service, deployment, or checkpointer.
- The shared graph runtime keeps checkpoint setup, health reporting, graph-version handling, and restart recovery consistent.
- A completed onboarding thread can resume after a mobile interruption without reconstructing state from UI memory.

The current `entryPoint: 'conversation' | 'notification'` contract should be extended in the implementation milestone with an explicit onboarding entry point. Until then, the existing `mode: 'onboarding'` must be treated as a declared contract placeholder, not as evidence that onboarding is already graph-driven.

## 3. Adaptive onboarding stages and transitions

The stages are semantic goals, not a mandatory question list. A future provider/orchestration layer chooses whether a useful question is warranted; the deterministic transition layer validates and applies that decision and rejects repetition.

```mermaid
flowchart TD
    A[Authenticated onboarding thread] --> B[Welcome and explain how Nemo works]
    B --> C[Understand existing financial habits]
    C --> D[Understand income patterns]
    D --> E[Understand priorities and concerns]
    E --> F[Understand financial goals]
    F --> G{Financial-context consent explicitly decided?}
    G -- No --> G1[Explain permission and ask for explicit choice]
    G1 --> G2{Enable or continue without}
    G2 -- Enable --> H[Persist consent in user_profiles]
    G2 -- Continue without --> I[Persist declined/ungranted state]
    G -- Yes --> H
    H --> J[Profile review and corrections]
    I --> J
    J --> K{User confirms profile}
    K -- Correction --> C
    K -- More information --> L[Ask only for necessary missing field]
    L --> J
    K -- Complete --> M[Commit compatible profile/onboarding state]
    M --> N[Mark onboarding complete and enter dashboard]

    C -. user supplies multiple facts .-> P[Extract candidate fields with provenance]
    D -. user supplies multiple facts .-> P
    E -. user supplies multiple facts .-> P
    F -. user supplies multiple facts .-> P
    P --> Q{Explicitly confirmed?}
    Q -- No --> R[Keep as user-provided candidate]
    Q -- Yes --> S[Keep as user-confirmed candidate]
    R --> J
    S --> J
```

### Stage behavior

1. **Welcome** — explain Nemo, the distinction between stored profile information, financial context, and financial actions. No consent is inferred from a natural-language answer.
2. **Existing financial habits** — gather habits and planning context, such as whether the user tracks spending or prefers a simple explanation. These are profile preferences, not verified financial records.
3. **Income patterns** — gather recurring/irregular income descriptions and optional estimates. Values remain user-provided or user-confirmed estimates; they are never labeled verified merely because the agent inferred them.
4. **Priorities** — gather concerns such as safe spending, debt comfort, or emergency savings.
5. **Goals** — gather goal title, target, horizon, and contribution preference where supplied.
6. **Financial-context consent** — present the reason and scope of access and require a separate explicit action. A conversational “yes” can be treated as an answer to discuss consent, but must not itself authorize access; the mobile consent action must persist the decision.
7. **Review and completion** — show extracted values, provenance, missing/uncertain fields, and skipped fields. The user can correct any item. Completion commits only the accepted, compatible profile state.

The workflow should ask one useful question at a time when the provider decides a follow-up would improve understanding, but a single response may fill several fields. Missing fields are observational only; optional fields remain skippable and completion is readiness-driven.

## 4. Proposed typed onboarding state

The following was the design target for 2.6D.2. The compatible runtime contracts and pure transition functions now live in `src/services/onboarding/conversationalOnboardingContracts.ts` and `src/services/onboarding/conversationalOnboardingTransitions.ts`.

```ts
type OnboardingFieldProvenance =
  | 'user_provided'
  | 'user_confirmed'
  | 'not_provided';

type OnboardingField<T> =
  | {
      status: 'provided' | 'confirmed';
      value: T;
      provenance: Extract<OnboardingFieldProvenance, 'user_provided' | 'user_confirmed'>;
      sourceMessageId: string;
      capturedAt: string;
    }
  | {
      status: 'not_provided';
      value: null;
      provenance: 'not_provided';
      sourceMessageId: null;
      capturedAt: null;
    };

interface ConversationalOnboardingState {
  authenticatedUserId: string;
  threadId: string;
  status: 'not_started' | 'in_progress' | 'awaiting_consent' | 'review' | 'completed';
  stage:
    | 'welcome'
    | 'habits'
    | 'income'
    | 'priorities'
    | 'goals'
    | 'consent'
    | 'review';
  profile: {
    preferredName: OnboardingField<string>;
    country: OnboardingField<CountryCode>;
    currency: OnboardingField<CurrencyCode>;
    employmentType: OnboardingField<string>;
    incomePattern: OnboardingField<string>;
    monthlyIncomeEstimate: OnboardingField<number>;
    financialLiteracyLevel: OnboardingField<UserProfile['financialLiteracyLevel']>;
    primaryChallenges: OnboardingField<string[]>;
    primaryGoalTitle: OnboardingField<string>;
    primaryGoalTarget: OnboardingField<number>;
    targetDate: OnboardingField<string>;
    existingSavingsBalance: OnboardingField<number>;
    existingDebtTotal: OnboardingField<number>;
    monthlyDebtPayment: OnboardingField<number>;
  };
  missingInformation: string[];
  pendingClarifications: string[];
  skippedFields: string[];
  consent: {
    aiContextRetrieval: 'not_decided' | 'granted' | 'declined' | 'withdrawn';
    persistedAt: string | null;
    consentVersion: string;
  };
  conversation: {
    messageIds: string[];
    lastUserMessageId: string | null;
    lastAssistantMessageId: string | null;
  };
  profileVersion: number;
  metadata: {
    createdAt: string;
    updatedAt: string;
    lastCommittedAt: string | null;
  };
}
```

The important invariant is that an LLM extraction is never a financial fact by itself. `user_provided` means the user stated it; `user_confirmed` means the user accepted it during review or an explicit correction flow; `not_provided` means the system must not fill it from inference. Existing `UserProfile` values remain the committed application profile, while this state represents the conversational candidate until review/commit.

### 2.6D.2 contract implementation boundary

The implementation keeps this state separate from the existing `OnboardingState` and `UserProfile` types. It adds no database field and does not change the graph. The transition layer accepts only structured extraction results and exposes pure operations for:

- Applying multiple user-provided candidates without upgrading their provenance.
- Confirming selected fields during review.
- Applying typed field corrections.
- Skipping only optional fields.
- Tracking typed ambiguities and validating one provider-selected clarification question.
- Selecting the next stage without repeating populated fields.
- Preparing review data without inventing missing values.
- Mapping only user-confirmed compatible fields to the existing profile/draft structures.
- Checking expected profile versions for stale-update conflicts.

Consent has two deliberate layers: `pendingAction` represents an explicit UI request awaiting authenticated persistence, while `persistedDecision` is the only state that can represent an authoritative grant. Conversation text cannot set either grant state. The transition layer performs no financial-context retrieval and no persistence itself.

## 5. Proposed graph structure and responsibilities

The unified graph should have an explicit entry router and separate onboarding nodes. Node names are descriptive responsibilities, not a requirement to split every sentence into a node.

```text
START
  → authenticate_and_scope
  → route_entry_point
      ├── companion_context_and_response
      │     → companion_approval_gate? → END
      └── onboarding_load_state
            → onboarding_understand_input
            → onboarding_extract_candidates
            → onboarding_validate_candidates
            → onboarding_select_next_question
            → onboarding_consent_gate? 
            → onboarding_review_or_commit
            → END
```

Responsibilities:

- `authenticate_and_scope`: use verified JWT identity; reject client identity overrides; derive the user-scoped thread.
- `route_entry_point`: select onboarding or companion behavior from a server-validated request entry point.
- `onboarding_load_state`: recover checkpoint state and reconcile it with the authenticated persisted profile/onboarding record.
- `onboarding_understand_input`: classify the user's intent as answer, correction, skip, consent discussion, review request, or completion request. It must not perform financial retrieval without persisted consent.
- `onboarding_extract_candidates`: extract only fields supported by the typed state and attach source message IDs and `user_provided` provenance.
- `onboarding_validate_candidates`: normalize formats, detect ambiguity, reject unsupported assumptions, and place unresolved values in `pendingClarifications`.
- `onboarding_apply_decision`: validate and apply the provider-selected intent, extraction, optional single question, topic change, summary, or finish decision. It must avoid repeating answered questions; missing fields never select questions automatically.
- `onboarding_consent_gate`: represent consent explanation and waiting state. The actual grant/withdraw action must be an explicit authenticated application operation, not an inferred graph result.
- `onboarding_review_or_commit`: render a review response or commit only accepted fields through the existing user-profile persistence path. It must not call `nemo_confirm_proposal_atomic`.
- `companion_approval_gate`: retain the existing interrupt, exact proposal identity/version validation, and atomic RPC execution unchanged.

Onboarding completion is not a financial mutation. It must never share the companion proposal approval path merely because both workflows use the same graph runtime.

## 6. Mobile/backend interaction contract

The existing `AgentTurnRequest` and `AgentTurnResponse` provide a starting point but are insufficient for the full adaptive flow. The implementation milestone should extend them compatibly rather than replacing existing fields.

Proposed request additions:

```ts
type OnboardingAction =
  | 'turn'
  | 'skip_field'
  | 'confirm_extracted_fields'
  | 'correct_field'
  | 'grant_context_consent'
  | 'decline_context_consent'
  | 'complete_review';

interface OnboardingRequestFields {
  onboardingAction?: OnboardingAction;
  onboardingStateVersion?: string;
  expectedProfileVersion?: number;
  fieldCorrections?: OnboardingCorrection[];
  consentAction?: 'grant' | 'decline' | 'withdraw';
}
```

`OnboardingCorrection` is a discriminated, field-specific union in the 2.6D.2 contract implementation; arbitrary field names and unrestricted correction payloads are not accepted by the transition engine.

Proposed response additions:

```ts
interface OnboardingResponseFields {
  onboardingStage?: string;
  onboardingStatus?: string;
  extractedOnboardingFields?: Array<{
    field: string;
    value: unknown;
    provenance: 'user_provided' | 'user_confirmed';
    sourceMessageId: string;
  }>;
  missingInformation?: string[];
  pendingClarifications?: string[];
  skippedFields?: string[];
  requiresExplicitConsentAction?: boolean;
  profileVersion?: number;
}
```

The mobile client should treat the response as a server-directed conversational state transition. It must not locally invent an extracted field, mark consent granted, or mark onboarding complete before the authenticated persistence operation succeeds. Existing `onboardingDraft` can remain as a compatibility input during migration, but it must not become a second authority beside the server checkpoint and persisted profile.

Basic conversation remains available when financial-context consent is absent. A financial question should return the existing consent-required explanation. A mutation request must still produce a pending proposal and require explicit proposal confirmation; onboarding answers cannot authorize a mutation.

## 7. Persistence and checkpoint lifecycle

### Source-of-truth boundaries

| Concern | Authoritative location | Purpose |
| --- | --- | --- |
| Authenticated identity | Verified Supabase JWT | User and thread scope |
| Committed profile | `public.user_profiles` columns | Existing application profile |
| Existing onboarding compatibility | `public.user_profiles.onboarding_state` | Current wizard progress and draft |
| Conversational execution state | LangGraph `PostgresSaver` checkpoint | Resumable stage, candidates, pending question, bounded message references |
| User-visible conversation | `public.ai_messages` | Durable chat history and future onboarding messages |
| Financial-context consent | `user_profiles.consent_ai_context` | Authoritative access gate |
| Financial execution | `nemo_confirm_proposal_atomic` | Only financial mutation boundary |

No new source of truth should be introduced. During 2.6D.2–2.6D.5, the candidate conversational state may be checkpointed while in progress, but committing profile values should continue through the authenticated profile repository. The existing JSONB onboarding state can carry compatible progress metadata until a later schema decision is explicitly approved; this milestone creates no migration.

### Resume and restart

1. Mobile sends an authenticated onboarding turn with a stable client message ID and logical onboarding thread key.
2. Backend derives the final `thread_id` from the JWT subject and the requested logical key.
3. Graph loads the PostgreSQL checkpoint and the authoritative profile snapshot.
4. The graph reconciles checkpoint `profileVersion` and persisted profile metadata before accepting a candidate update.
5. The graph persists user-visible messages and checkpoint state before returning the next question or review state.
6. A backend restart reopens the same checkpoint from PostgreSQL; a mobile retry with the same client message ID is idempotent at the message/persistence boundary.

If the checkpoint is missing but `onboarding_state` exists, the backend should reconstruct a safe onboarding state from the persisted compatible state and begin a new graph checkpoint under the same user-scoped logical thread. If the persisted profile is already complete, the client should enter the dashboard or an explicit edit-onboarding flow rather than replaying onboarding automatically.

### Stale writes and concurrent updates

The future commit operation should require an expected profile version and use a server-side compare-and-swap or serialized authenticated profile queue. A stale mobile request must return a conflict and cause a fresh hydration/review; it must not overwrite newer profile or consent data. Auth epochs continue to protect account switching on mobile, while server user scope protects cross-account access.

## 8. Consent and financial safety

- Consent defaults to disabled in new profiles and remains disabled when the user declines.
- Consent is granted only by an explicit authenticated UI action (`grant_context_consent`), persisted to `user_profiles.consent_ai_context`.
- Natural-language answers such as “sure,” “that sounds good,” or a financial statement cannot be treated as consent by the extraction node.
- Financial-context retrieval reads the persisted consent source on the backend for every request requiring personal financial records.
- Withdrawal updates the same authoritative field and blocks subsequent retrieval after the persisted update is observed.
- Basic, non-financial conversation remains available without consent.
- Financial changes remain proposals until explicit approval.
- The graph interrupt is not authorization.
- Financial execution remains exclusively through `nemo_confirm_proposal_atomic`, with its existing ownership, version, RLS, idempotency, and concurrency protections.

## 9. Existing-data compatibility

Reusable existing profile fields include `preferredName`, `country`, `currency`, `locale`, `employmentType`, `financialLiteracyLevel`, `primaryChallenges`, `monthlySavingsTarget`, `existingDebtTotal`, and `monthlyDebtPayment`. Existing accounts, income sources, budgets, goals, transactions, and statement-review records remain unchanged.

The fixed wizard's draft fields map into conversational candidates as follows:

| Existing draft field | Conversational treatment |
| --- | --- |
| `preferredName`, `country`, `currency` | User-provided profile identity/preferences |
| `employmentType`, `monthlyIncomeEstimate`, `incomeFrequency` | User-provided income pattern/estimate |
| `fixedRentOrHousing`, `fixedUtilitiesAndBills` | User-provided recurring expense estimates |
| `existingSavingsBalance`, `existingDebtTotal`, `monthlyDebtPayment` | User-provided balance/debt estimates |
| `primaryGoalTitle`, `primaryGoalTarget`, `challenges` | User-provided priorities and goals |
| `literacyLevel` | User-provided communication preference |

Completed profiles remain readable by the existing dashboard because the committed `UserProfile` shape is preserved. Existing users should not be silently re-onboarded. A deliberate “Edit onboarding” action can open a resumable conversational thread seeded from the committed profile, with every seeded value labeled as existing persisted data rather than newly inferred data.

## 10. Failure and recovery behavior

- **Network failure before persistence:** return a retryable error; do not advance the authoritative stage.
- **Persistence failure:** keep the prior committed profile and consent unchanged; surface the error to mobile; do not display the candidate as committed.
- **Checkpoint interruption:** resume from PostgreSQL with the same user-scoped thread.
- **Duplicate client retry:** use the stable client message ID and idempotent persistence behavior; return the same logical turn result where possible.
- **Stale profile version:** reject the commit with a conflict, hydrate the latest profile, and ask the user to review the affected fields again.
- **Account switch or logout:** invalidate the mobile auth epoch and discard late hydration/commit results. A checkpoint for the former user remains inaccessible to the new user because thread scope is derived from the new JWT.
- **Consent withdrawal during onboarding:** persist withdrawal, clear any financial-context retrieval capability, and retain only non-sensitive conversational onboarding progress needed to continue.
- **Model uncertainty or malformed extraction:** keep the field pending clarification or not provided. Never write an inferred amount, balance, or goal as an established fact.
- **Graph-state version mismatch:** apply the existing graph version strategy; migrate only through an explicitly versioned compatibility reader or start a fresh onboarding checkpoint while retaining persisted profile/chat history.

## 11. Testing strategy and implementation sequence

### 2.6D.2 — Contracts and pure state transitions

- Add typed onboarding candidate/provenance contracts without removing existing `OnboardingState` fields.
- Test extraction of multiple answers from one message, corrections, skips, ambiguity, and no-inference behavior.
- Test provider-selected questions do not repeat answered fields, missing fields do not trigger questions, and at most one question is applied.
- Test consent actions are distinct from conversational text.
- Test mapping between candidate state and existing profile/draft fields.

### 2.6D.3 — Unified graph entry point and durability

- Add the onboarding entry route/subgraph to the existing compiled graph.
- Test user-scoped thread derivation and cross-user rejection.
- Test checkpoint creation, interrupt/resume, restart recovery, and graph-version handling using disposable PostgreSQL 16.
- Test checkpoint state contains bounded references rather than credentials, raw files, or audio.
- Test stale profile version conflicts and idempotent client retries.

### 2.6D.4 — Mobile integration and compatibility

- Replace only the onboarding screen's orchestration boundary with the authenticated agent client; preserve existing profile fields and review/edit affordances.
- Test sign-in, sign-out, account switching, hydration races, completed-profile compatibility, and offline/local-mode fallback.
- Verify explicit consent grant/decline/withdrawal on the Pixel 8 emulator, including app restart and backend recognition.
- Verify basic conversation without consent and financial-context blocking after withdrawal.

### 2.6D.5 — Security, recovery, and acceptance

- Test RLS isolation for profile, onboarding state, and `ai_messages`.
- Test client-provided user IDs, thread IDs, profile versions, and consent claims cannot override JWT identity or persisted consent.
- Test no onboarding path reaches `nemo_confirm_proposal_atomic` without the companion proposal approval action.
- Test concurrent turns and concurrent review commits do not lose fields or create duplicate commits.
- Run root/backend typechecks, unit tests, PostgreSQL checkpoint tests, live RLS tests, restart tests, and authenticated Pixel 8 acceptance tests.

## 12. Unresolved questions

1. Which production model/provider will perform natural-language extraction? The current backend core is deterministic and has no onboarding LLM extraction implementation.
2. What minimum profile completeness is required before dashboard entry? The existing wizard permits incomplete dashboard entry, but conversational onboarding needs an explicit policy for required versus optional fields.
3. Should candidate onboarding fields be visible in `ai_messages`, checkpoint-only, or both? This affects retention, review UX, and privacy without changing the current schema.
4. What is the exact expected-profile-version conflict UX on two devices?
5. Should a user-confirmed estimate become a committed `UserProfile` field immediately or only at final review?
6. How should multilingual extraction and correction work beyond the current `languageHint: 'auto' | 'en' | 'hi'` contract?
7. What retention and deletion behavior applies to onboarding conversation history after completion?

These questions do not justify changing the current implementation in 2.6D.1. They should be resolved before the corresponding 2.6D.2 contract work is finalized.

## 13. Recommended next milestone

Proceed to 2.6D.2: define and test the typed onboarding candidate state, provenance rules, stage-selection policy, and backward-compatible request/response extensions. Do not begin by replacing `OnboardingScreen.tsx`; first establish the state contract and pure transition tests so the existing wizard can remain a compatibility surface during the staged migration.

