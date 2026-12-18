# Nemo 2.7.4 — Nemo Experience Audit

Audit date: 2026-12-17  
Scope: read-only source inspection. No application, asset, dependency, backend, database, configuration, or financial-execution files were changed.

## 1. Executive assessment

Nemo has the right architectural boundaries: typed and voice input converge on `sendNemoPrompt`, financial context is consent-gated, grounded facts carry provenance, and mutations become versioned proposals that require explicit confirmation. Account-switch protection uses the workspace coordinator's auth epoch, and backend threads are server-scoped to the authenticated user.

The main experience problem is hierarchy. `NemoScreen` currently makes the character, voice controls, speech settings, new-chat control, language chips, status banners and conversation itself compete inside one large hero surface. The conversation is present, but it is not the unmistakable primary action. The second major issue is recovery clarity: a failed typed request can leave the locally appended user message visible without a screen-level retry/error path, and successful backend proposal confirmation does not render the backend execution response or refresh the workspace in this path.

The implementation direction should be a conversation-first composition around existing behavior:

1. compact Nemo identity and one-line capability cue;
2. conversation history and current response;
3. composer with clearly discoverable typed and voice input;
4. contextual transcript review or proposal review only when relevant;
5. secondary voice/playback preferences behind compact controls.

## 2. Current architecture and hierarchy

### Mobile screen

`src/screens/NemoScreen.tsx` renders a single `KeyboardAvoidingView` containing:

1. A large elevated hero card with the full Nemo character.
2. “Ask Nemo” copy and a safety/grounding sentence.
3. Voice recording, cancel, speak-replies, stop-speech and new-chat controls.
4. Language and speech-rate chips.
5. Recording, transcription, voice, proposal and speech error banners.
6. Transcript review/edit/send workbench when voice transcription completes.
7. Full conversation history with speaker labels, listen controls, grounded facts, proposal cards and follow-up suggestions.
8. A fixed bottom composer with text input and Send.

The composer is the only permanently obvious place to ask a question, but it is below the large configuration-heavy hero. On a small screen, the first interaction is likely to be character/configuration exploration rather than typing or speaking.

### State and persistence

`NemoStoreContext` owns the authoritative mobile workflow:

- `sendNemoPrompt` creates a UUID user message and immediately appends it to the workspace.
- In Supabase mode it attempts to persist the user message to `ai_messages`.
- With the backend configured, it posts `action: 'turn'`, `mode: 'companion'`, `threadId: 'default'` and the stable `clientMessageId`.
- The backend response becomes a Nemo `ChatMessage` containing reply text, state, follow-up suggestions, proposal and grounded facts.
- In local mode the deterministic `nemoOrchestrator` produces the answer and local persistence is attempted.
- Auth epoch/user checks discard stale responses after account switching.

Supabase hydration loads chronological `ai_messages` rows into `chatMessages`. `clearChatHistory` replaces the local history and, in Supabase mode, deletes the authenticated user's `ai_messages` before inserting a fresh welcome message. This is materially stronger than a visual “new thread” action: it is destructive history deletion.

### Backend boundary

`src/services/ai/agentClient.ts` validates that the backend response contains `replyText` and `threadId`, but the companion `postAgentTurn` path has no timeout, abort controller, 401 refresh, or structured response validation beyond those two fields. The backend server resolves the supplied thread to a user-scoped thread before invoking the graph. Proposal approvals and rejections also use the backend entry point when configured.

The server-side graph/core preserve the important safety boundary: conversational turns may return a pending proposal, while confirmation loads the persisted proposal and routes financial execution through the atomic persistence/RPC path. A LangGraph interrupt is not itself authorization.

## 3. Typed-message interaction flow

### Actual path

```text
User types prompt
  → submitPrompt trims and ignores empty input/active send
  → user message is appended locally with a generated UUID
  → Supabase ai_messages persistence is attempted
  → backend /v1/agent/turn (or local orchestrator)
  → account epoch/user guard
  → Nemo message appended with grounded facts/proposal/suggestions
  → thread scrolls to end
```

The backend request includes a stable client message ID, so retry/idempotency support exists at the request boundary. The local path preserves conversation history and uses the same `sendNemoPrompt` entry point.

### Findings

- The user message is visible immediately, which makes the interface responsive.
- The composer is shared by typed and reviewed voice text, preserving one conversation pipeline.
- There is no screen-level `try/catch` around `sendNemoPrompt`. A backend timeout/provider failure rejects the promise, but `NemoScreen` only resets its local `sending` flag in `finally`; it does not display a recoverable error or provide a retry for the failed prompt.
- The local user message may remain in the UI after a failed remote request. The user is not told whether it was persisted, queued, or only locally staged.
- `postAgentTurn` has no bounded timeout in the companion path. The UI may remain in an in-progress state until the underlying fetch resolves or fails.
- The current thread ID is always the literal client value `default`; server-side scoping protects ownership, but the UI does not expose a conversation identity or distinguish a new logical conversation from the existing one.
- Follow-up suggestion pills call the same `submitPrompt`, which is good for consistency, but they are visually mixed with ordinary message content and can compete with the composer.

User problem solved by the recommended change: a user should always know whether Nemo received the message, is thinking, failed, or needs a retry.

## 4. Voice interaction flow

### Actual path

```text
Tap Push to Talk
  → request microphone permission
  → configure audio mode and start recorder
  → timer enforces MAX_RECORDING_DURATION_MS
  → Stop
  → stop recorder and validate URI/duration/size
  → transcribe through authenticated transcription service
  → delete temporary audio
  → show editable transcript review
  → user edits, cancels, retries, or sends
  → reviewed text calls the same submitPrompt as typed input
```

`useVoiceConversation` also cancels recording when the app backgrounds, cleans temporary files on cancel/error/unmount, supports recording permission denial, and stops speech before a new recording. `expo-speech` is used for automatic and per-message playback. Sensitive proposal messages are excluded from automatic speech by `shouldAutoSpeakResponse`, while a user can explicitly listen to a message.

### What works

- Voice is optional; typing remains available.
- Recording cancellation and temporary-file cleanup are implemented.
- Maximum recording duration is enforced.
- Transcripts are reviewed and editable before submission.
- Transcript retry starts a new recording rather than duplicating the reviewed message.
- Voice-reviewed messages enter the same `sendNemoPrompt` pipeline as typed messages.
- Permission denial provides a typed-input fallback.
- Reduced-motion and character state mapping are preserved through existing state selectors.

### Voice risks and complexity

- The hero exposes recording, cancel, speak replies, stop speech, new chat, language, and speed controls together. This makes the primary voice affordance discoverable but makes its meaning less clear.
- The recording control uses emoji in visible labels (`🎤`, `⏹`, `⏳`, `🔊`). This creates platform-dependent visual noise and duplicates accessibility labels.
- Language chips are always visible, while speech-rate chips appear only after enabling replies. These are preferences, not primary conversation actions.
- `handleConfirmTranscript` resets the voice state before `submitPrompt`. If submission fails, the transcript draft is no longer available for a retry in the voice review workbench.
- A transcription failure shows a recoverable banner, but the user can only dismiss it or type; the source recording has already been cleaned up, so “retry” means re-recording rather than retrying transcription.
- The UI-level `sending` flag prevents duplicate sends in one mounted screen, but the voice hook's `isSubmittingConfirmed` state is not used by `NemoScreen` to provide a separate durable retry state.

User problem solved by the recommended change: voice should feel like a second way to ask the same companion, not a separate workflow with its own settings dashboard.

## 5. Read-only answers versus financial proposals

### Read-only answers

The local orchestrator checks `snapshot.profile.consent.aiContextRetrieval` before retrieving financial context. If consent is disabled, it returns a consent explanation and no grounded facts. With consent, deterministic finance snapshots produce answers for Available-to-Spend, budgets, spending, goals and general financial questions. Grounded facts are rendered with a `ProvenanceBadge`, preserving verified, calculated, estimated, imported and user-entered distinctions.

The backend companion path returns `groundedFacts` and `pendingProposal` through the provider-independent `AgentTurnResponse`. The mobile message model preserves both fields.

### Financial proposals

The local and backend paths recognize supported mutation requests and construct a `PendingMutationProposal` with:

- operation type;
- summary;
- untyped payload containing operation-specific details;
- pending/confirmed/cancelled status;
- proposal version;
- backend owner/message identity when versioned.

The UI presents the proposal summary, status and Confirm & Save / Cancel controls. Confirmation is explicit; ordinary conversational wording does not execute a mutation. Backend approval includes message ID, proposal ID and expected version. Server-side confirmation validates ownership/version/status and uses `nemo_confirm_proposal_atomic` in the Supabase adapter.

### Trust gaps

- The proposal card renders only `proposal.summary`, not the structured amount, currency, category, account, goal or date fields in `proposal.payload`. For a financial action, a summary may not be enough for exact review.
- The current card label says “CONFIRMATION REQUIRED”, but does not explicitly state “Nothing changes until you confirm” or identify the exact operation in a structured review layout.
- On backend confirmation, the mobile store marks the local proposal `confirmed` after the response but does not append the backend execution response as a new Nemo message and does not visibly reconcile the workspace in this path. The user sees “CONFIRMED & SAVED” from local state, while updated account/transaction data may not be visible until later hydration.
- A failed confirmation keeps the proposal pending and shows an error banner, which is safe, but the banner is global to the screen and does not identify whether the server rejected the proposal, the version was stale, or execution status is uncertain.
- The backend contract supports revision, but the mobile Nemo screen does not expose a structured revise/edit proposal interaction. A user can send another message, but the relationship to the pending proposal is not explicit.
- Confirmation buttons for multiple pending proposals are disabled globally when any proposal confirmation is active, which avoids concurrent UI submissions but is not explained to the user.

User problem solved by the recommended change: before a financial mutation, the user should see exactly what Nemo will change, which account/category/goal is involved, and that approval is the only authorization step.

## 6. Conversation history and continuity

### Strengths

- Supabase hydration loads persisted `ai_messages` in chronological order.
- Message IDs are stable for persisted rows and user sends.
- User ownership is enforced by the data layer and backend user-scoped thread resolution.
- Auth epoch checks prevent stale responses from the previous account being committed after account switching.
- Local workspaces persist chat messages through the existing workspace persistence path.
- A clear welcome message exists for an empty conversation.

### Risks

- “New chat” deletes all persisted `ai_messages` for the authenticated user instead of creating a separate thread or clearly archiving the current one. The label understates the consequence and the action has no confirmation in `NemoScreen`.
- The visible UI does not show timestamps, thread identity, message persistence state, or a clear distinction between a just-staged user message and a server-persisted response.
- The entire conversation is rendered in one `ScrollView`; there is no bounded history strategy, virtualization, or “jump to latest” behavior for long conversations. This may remain acceptable for current usage but should be validated with long histories.
- The screen scrolls to the end after a response using a delayed timer, but there is no explicit scroll behavior when the keyboard opens or when a new user message is added. The composer is fixed below the scroll view, so small-screen keyboard behavior is runtime-sensitive.
- There is no explicit resume/interrupted-request state in the mobile conversation UI. A process death or network interruption leaves the persisted history to be rehydrated, but there is no source-level evidence of a recoverable “request in progress” or retryable pending send record.

## 7. Error and recovery findings

| Condition | Current behavior | Assessment |
|---|---|---|
| Backend unavailable / HTTP failure | `postAgentTurn` throws; `NemoScreen` does not catch `submitPrompt` errors | P1 recovery gap: no visible retry or clear request failure. |
| Network timeout | Companion client has no explicit timeout | P1: response wait can be unbounded from the screen’s perspective. |
| Session expiry | Companion `postAgentTurn` requires a token but has no 401 refresh path | P1: user receives a generic failure only if a caller surfaces it; no sign-in recovery in Nemo. |
| Provider/model failure | Backend error propagates to client; no specialized UI state | P2: generic retry can be sufficient, but must not imply data/action success. |
| Consent disabled | Local orchestrator returns a consent explanation and no financial facts | Strong boundary; preserve. Backend authorization remains server-controlled. |
| Ambiguous read-only question | Local orchestrator returns a clarification/fallback response | Safe; should be visually distinct from a provider failure. |
| Voice permission denied | Voice error banner explains settings/typing fallback | Good recovery path. |
| Transcription failure | Audio is cleaned up and an error banner is shown; user can dismiss/type/re-record | Safe, but the reviewed text is not retained and retry is not transcription-level. |
| Proposal confirmation failure | Proposal remains pending and `proposalError` is shown | Safe state retention; error specificity and retry affordance need improvement. |
| Proposal execution uncertainty | Backend response is required before local confirmed state is set; no visible execution receipt/reconciliation | The UI should not claim success beyond the server response and should show the returned outcome. |
| Account switch / stale response | Auth epoch and user checks discard stale responses | Strong source-level protection; runtime remains unverified. |
| Persistence failure for user/reply | Sync warning is set, but conversation may continue | P2: the user needs to know whether a message is local-only or persisted. |

## 8. Problems ranked by user impact

### P1 — Conversation is not the dominant first action

The full character hero and multiple configuration controls precede the message history and fixed composer. A user must visually parse voice, playback, language, speed and new-chat controls before reaching the primary ask surface.

Recommendation: make the first viewport compact identity → latest conversation/empty prompt → composer; move language/speed into a secondary voice preferences control. This uses existing functionality and solves discoverability without removing voice.

### P1 — Failed typed requests have no visible recovery path

`sendNemoPrompt` is invoked without a screen-level catch. The user can see their staged message but no actionable “Retry” or “Nemo could not respond” state.

Recommendation: retain the failed prompt as a retryable local message state or show an adjacent recoverable error tied to that request. Do not silently fall back or mark a response successful. This is supported by existing error/banner primitives but requires a small mobile state change.

### P1 — Backend companion request has no bounded timeout or refresh recovery

The onboarding client has timeout/401 behavior, but the companion client does not. A conversational screen should not wait indefinitely or require a full sign-out for an expired token.

Recommendation: add the same bounded request/re-auth pattern only to the existing companion client contract, preserving backend APIs. This is an implementation recommendation, not performed here.

### P1 — “New chat” is destructive history deletion

`clearChatHistory` calls `deleteUserAiMessages` for the authenticated user. A user-facing “New chat” label suggests starting a new thread, not deleting every persisted conversation.

Recommendation: add confirmation and explicit copy at minimum; if the existing architecture cannot support multiple threads, label it as clearing conversation history. Do not imply thread creation that does not exist.

### P1 — Proposal review is too compressed for financial actions

Only a summary is displayed, while the structured payload contains the fields the user needs to verify. The approval button is clear, but the exact mutation is not always independently inspectable.

Recommendation: render operation-specific payload details using existing proposal data, with a clear “Nothing changes until you confirm” statement. Preserve versioned approval and atomic execution.

### P2 — Confirmation result is not fully reconciled in the mobile conversation

The backend response carries `executionOutcome`, but the current confirmation path uses only `nemoState` and local proposal status. The user does not see a structured execution result or immediate refreshed record.

Recommendation: render the returned outcome and rehydrate/reconcile authoritative workspace data after confirmed execution, without duplicating execution.

### P2 — Voice and playback controls are visually noisy

Emoji labels, preference chips and action pills share one wrapping control area. This makes controls discoverable but not calm or predictable.

Recommendation: retain Push to Talk and active recording/cancel controls in the primary area; move language, rate and Speak Replies into a compact preferences affordance. Use semantic icon/accessibility labels instead of emoji text.

### P2 — Voice review is safe but loses the transcript on send failure

The transcript draft is reset before the unified submit call. A failed send therefore loses the edited transcript and requires re-recording.

Recommendation: clear the draft only after successful submission, or preserve it in a retryable failed state. This uses the existing review state and does not create a second pipeline.

### P2 — Persistence state and response lifecycle are opaque

There is no visible distinction between staged, persisted, responding, failed, and confirmed messages. This is especially important for financial actions and network failure.

Recommendation: introduce concise per-request status copy or message affordances, not a permanent banner stack.

### P3 — Long-history and accessibility behavior require runtime validation

The screen uses a single scroll view and many direct pressables/chips. Some controls have labels, but language/rate/new-chat/suggestion controls lack consistent accessibility labels or selected/expanded state exposure. Small-screen keyboard, long-message and screen-reader behavior remain unverified.

## 9. Proposed screen hierarchy and wireframe

```text
┌──────────────────────────────────────┐
│ Nemo                         ⋯       │  compact identity / preferences
│ Ask anything about your money        │
├──────────────────────────────────────┤
│                                      │
│ Nemo: I can explain your spending,   │
│ answer grounded questions, and       │
│ prepare actions for your approval.   │
│                                      │
│ You: How much can I spend this week? │
│                                      │
│ Nemo: Based on recorded figures...   │
│ [Verified ₹…] [Calculated …]         │
│                                      │
├──────────────────────────────────────┤
│ [Ask Nemo…                         ] │
│ [Voice]                         [Send]│
├──────────────────────────────────────┤
│ Optional: proposal review            │
│ Add ₹450 expense · Groceries         │
│ Nothing changes until you confirm.   │
│ [Cancel]                  [Confirm]   │
└──────────────────────────────────────┘
```

### Empty conversation

Show compact identity, one sentence describing supported questions, a few existing example prompts, and the composer. Keep full character presentation optional/compact. Do not show language/rate controls until voice preferences are opened.

### Active conversation

Keep the latest response and composer visually primary. Grounded facts stay attached to the relevant answer. Follow-up suggestions appear after the response and should not push the composer out of view unnecessarily.

### Recording

Replace the normal voice action with a clear recording state, timer and Cancel/Stop actions. Hide unrelated preferences while recording. Preserve the current duration limit and cleanup behavior.

### Transcript review

Show the editable transcript as the current input draft with Cancel, Retry recording and Send. Keep the draft if the send request fails so it can be retried.

### Agent response in progress

Keep the user message visible, show one inline “Nemo is thinking…” state, disable duplicate send, and preserve a retry action if the response fails.

### Pending proposal

Place the proposal immediately after the relevant Nemo response, not as a generic banner. Show structured operation details, exact amount/currency and destination fields available in the payload, current proposal version where helpful, and explicit approval language.

### Completed/rejected proposal

Show a compact receipt/status attached to the original proposal. For confirmation, show the server execution outcome and refreshed authoritative record state when available. For rejection, show “Nothing was changed” and leave the conversation usable.

### Error/recovery

Use one contextual inline error associated with the failed request. Distinguish “Nemo could not respond,” “session expired,” “voice transcription failed,” and “proposal could not be executed.” Provide the smallest valid recovery: Retry, Sign in again, Re-record, or Review proposal.

## 10. Existing functionality and contracts to preserve

- `NemoStoreContext.sendNemoPrompt`, auth epoch checks and workspace coordinator ownership boundaries.
- `postAgentTurn` and `/v1/agent/turn` request/response contract, including `clientMessageId`, `groundedFacts`, `pendingProposal`, `executionOutcome` and `nemoState`.
- `agentContracts.ts` proposal identity/version validation and approval payload.
- `nemoOrchestrator.ts` consent gate, deterministic calculations, grounded facts and explicit proposal generation.
- `useVoiceConversation.ts`, `voiceHelpers.ts` and `transcriptionClient.ts` recording limits, permission handling, cleanup, transcript review and TTS behavior.
- `ai_messages` persistence and existing RLS/authenticated ownership.
- `confirmProposal`/`cancelProposal` and the `nemo_confirm_proposal_atomic` execution boundary.
- `DesignPrimitives`, existing theme tokens, official character assets and reduced-motion behavior.

No backend, graph, provider, database, consent or financial-execution change is required for the audit recommendations.

## 11. Likely implementation files

The next implementation milestone should remain narrowly scoped to:

- `src/screens/NemoScreen.tsx` — hierarchy, contextual controls, inline request/error states and structured proposal presentation.
- `src/store/NemoStoreContext.tsx` — only if request status, execution reconciliation or non-destructive new-chat semantics require mobile state support.
- `src/services/ai/agentClient.ts` — bounded timeout and authenticated retry for companion turns, if approved.
- `src/hooks/useVoiceConversation.ts` — preserve transcript draft through failed submission if the screen state change cannot do it alone.
- `src/components/DesignPrimitives.tsx` — reuse or narrowly extend shared actions/status patterns; do not create a new conversation framework.
- Focused tests in `tests/` for request failure recovery, proposal display/approval status, transcript preservation and history actions.

Backend files should remain unchanged unless a tested mobile contract discrepancy is found during implementation.

## 12. Ordered implementation plan

1. Add a small screen-level conversation state model for sending, response failure, transcript-send failure and proposal execution outcome; keep request identity stable.
2. Recompose the first viewport so composer/history are primary and character/preferences are compact or contextual.
3. Add bounded companion request timeout and safe session-expiry recovery using the existing authenticated client boundary.
4. Preserve voice transcript drafts until submission succeeds; keep recording cancellation and cleanup unchanged.
5. Present proposal payload details and explicit “nothing changes until confirmation” copy without changing approval semantics.
6. Render backend execution outcomes and reconcile authoritative workspace state after successful confirmation.
7. Clarify or confirm destructive “New chat” behavior; do not claim multiple threads unless implemented.
8. Apply shared accessibility roles, labels, selected states and touch-target conventions to chips, preferences, suggestions and message actions.
9. Add deterministic tests, then validate long history, keyboard, safe area, reduced motion, text scaling and screen-reader behavior on a working emulator/device.

## 13. Acceptance criteria for 2.7.4 implementation

- The first viewport makes asking Nemo by text or voice immediately discoverable.
- Conversation history and composer visually outrank configuration controls.
- Typed and reviewed voice messages use the same request path and stable request identity.
- Recording permission denial, cancellation, duration limit, transcript review and re-recording remain safe and understandable.
- Failed requests show a recoverable, request-specific error and never imply an answer or financial mutation succeeded.
- Companion requests have bounded waiting behavior and safe session-expiry handling.
- Read-only answers and financial proposals are visually distinct.
- Proposal review exposes the exact supported operation details, amount/currency and destination fields before approval.
- Approval remains explicit and continues through the existing versioned atomic execution boundary.
- Confirmation and rejection show authoritative outcome states without duplicate execution.
- “New chat” behavior is accurately described and does not silently destroy history.
- Grounded facts retain provenance and financial context remains consent-gated.
- Account-switch and stale-response protections remain intact.
- Accessibility, reduced motion, keyboard, safe-area and long-history behavior are validated separately at runtime.

## 14. Runtime verification status

No emulator, device, screenshot or runtime inspection was performed for this audit. `adb` is not available on the current PATH. Therefore keyboard layout, long-history scrolling, text scaling, screen-reader announcements, safe-area behavior, microphone permission UI and TTS behavior remain source-level assumptions rather than runtime findings.

## 15. Conclusion

Nemo already has a safe and capable conversation architecture. The next improvement is not more controls or a new agent: it is a calmer conversation-first hierarchy, explicit request recovery, structured proposal review and truthful continuity semantics. Those changes can be implemented within the current mobile store, client, voice hook and backend contracts while preserving consent and approval boundaries.
