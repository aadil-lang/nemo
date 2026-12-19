# Nemo 2.9.6C — Character Experience Integration Audit

**Date:** 2026-12-19  
**Audit Type:** Read-only implementation audit (no code, tests, dependencies, assets, or backend modified).  
**Files Inspected:**
- `src/components/CompanionStage.tsx`
- `src/screens/NemoScreen.tsx` (lines 145–165, 235–310)
- `src/screens/HomeScreen.tsx` (lines 345–380)
- `src/components/NemoCharacter.tsx` (lines 1–45)
- `src/services/character/nemoCharacterMotion.ts` (lines 40–105)
- `docs/product/PRODUCT_CONSTITUTION.md`

---

## 1. Executive Verdict

**Verdict: Pass with Minor Follow-Ups (Conditionally Verified in Source)**

`CompanionStage` cleanly integrates Nemo's existing `NemoCharacter` and `useCharacterMotionController` without introducing a parallel animation system, new dependencies, or financial/approval regressions. All state-selection invariants hold in source. Two concrete accessibility/UX polish items (P1/P2) and on-device visual verification remain.

---

## 2. Findings Across the Five Audit Areas

### 1. Home Hierarchy & Financial Context
- **Status:** **Pass** *(verified in source; device layout requires emulator/device verification)*
- **Evidence:** `src/screens/HomeScreen.tsx` (lines 354–368) renders `CompanionStage` (`variant="strip"`) below the Financial Position hero and keeps `availableToSpend.sufficiencyStatus === 'insufficient'` messaging intact (`'I can help you add the information needed for a safe estimate.'`).
- **Issue Found (P1 — Accessibility):** The outer `Pressable` in `HomeScreen.tsx` (line 363) passes `accessibilityLabel="Open Nemo companion"`, which overrides the inner speech-bubble `message` for screen readers (TalkBack/VoiceOver will announce `"Open Nemo companion"` without reading the contextual takeaway).
- **Recommendation:** Include the contextual message in the `accessibilityLabel` (or omit overriding it on the wrapper).

### 2. Nemo Conversation Experience
- **Status:** **Pass** *(verified in source; keyboard-open small-screen layout requires device verification)*
- **Evidence:** `src/screens/NemoScreen.tsx` (lines 264–285) shows `CompanionStage` (`variant="hero"`, `presentation="full"`) **only** when `!hasConversation`. Once conversation begins, only the compact `identityRow` (lines 244–262) renders, preserving vertical space for message history and the multiline composer.
- **Minor Issue (P2):** In `NemoScreen.tsx` (`showVoicePrefs` panel), expanding voice preferences renders a second compact `NemoCharacter` right below the hero/header.
- **Minor Issue (P2):** When `!hasConversation` and `activeState` is neither `'listening'` nor `'thinking'`, the hero speech bubble always displays `'Your money. Understood.'` regardless of whether `activeState` is `'concerned'` or `'happy'`.

### 3. Character State Correctness
- **Status:** **Pass** *(verified in source and covered by `tests/characterMotion.test.ts`)*
- **Evidence:** `src/services/character/nemoCharacterMotion.ts` (lines 43–105) and `src/screens/NemoScreen.tsx` (lines 148–157):
  - `listening`: strictly requires `isRecordingActive || voiceState.phase === 'recording'` (line 85, line 154).
  - `thinking`: strictly requires `isSubmitting` (`sending || voiceState.phase === 'transcribing'`, line 86, line 155).
  - `concerned`: requires `hasOverBudget || availableToSpend < 0` on Home (line 74), or `hasOverBudget` on Plan (line 97).
  - `celebrating`: gated by `options.hasMilestone === false ? 'happy' : 'celebrating'` (line 61) and `shouldTriggerGoalCelebration` thresholds `[25, 50, 75, 100]` (line 101).
  - `happy`: tied to `onboarding_answer_completed` / `financial_action_succeeded` (lines 52–54).
  - `idle`: default fallback (line 51, line 65, line 87).

### 4. Visual System, Theme & Accessibility
- **Status:** **Partial** *(token parity verified in source; contrast & screen-reader rendering require device verification)*
- **Evidence:** `src/components/CompanionStage.tsx` uses `theme.colors.primaryTint`, `theme.colors.border`, `theme.colors.surface`, `theme.colors.textPrimary`, `theme.colors.textSecondary`, and `theme.radius.card`, inheriting `reducedMotion` from `NemoCharacter`.
- **Gap:** P1 `accessibilityLabel` override on Home's tappable `CompanionStage` (see Area 1).

### 5. Regression & Architectural Boundaries
- **Status:** **Pass** *(verified in source and `npm test`: 125 passed, 0 failed, 6 skipped)*
- **Evidence:** No changes to `financeEngine.ts`, `MoneyFlowSummary`, segment-aware `Activity` navigation, offline snapshot banners, draft persistence, account isolation, voice transcript review, or `nemo_confirm_proposal_atomic`. Zero duplicated state logic or new dependencies.

---

## 3. State-Transition Mapping Table

| State | Trigger Condition | Source Reference |
| :--- | :--- | :--- |
| `listening` | `isRecordingActive \|\| voiceState.phase === 'recording'` | `nemoCharacterMotion.ts:85`, `NemoScreen.tsx:154` |
| `thinking` | `sending \|\| voiceState.phase === 'transcribing'` / `isSaving` | `nemoCharacterMotion.ts:55-57,86,96`, `NemoScreen.tsx:155` |
| `concerned` | `hasOverBudget \|\| availableToSpend < 0` | `nemoCharacterMotion.ts:62-63,74,97` |
| `celebrating` | `goal_milestone_reached` across `[25, 50, 75, 100]` | `nemoCharacterMotion.ts:60-61,95,101-105` |
| `happy` | `onboarding_answer_completed` / `financial_action_succeeded` | `nemoCharacterMotion.ts:52-54,61` |
| `idle` | Default / `welcome_opened` / `voice_recording_stopped` / `routine_state_update` | `nemoCharacterMotion.ts:48-51,65,87,98` |

---

## 4. Prioritised Issues

- **P0:** None.
- **P1:** Include `HomeScreen`'s `CompanionStage` contextual message in its `accessibilityLabel` (currently masked by `"Open Nemo companion"`).
- **P2:** Avoid rendering a duplicate `NemoCharacter` inside `showVoicePrefs` in `NemoScreen.tsx`; align hero bubble copy with `'concerned'`/`'happy'` states when applicable.

---

## 5. Device Verification Checklist

- [ ] Verify light & dark theme contrast on `CompanionStage` (`Home` and `Nemo`).
- [ ] Verify TalkBack announces contextual message on `Home`'s tappable `CompanionStage`.
- [ ] Verify keyboard-open layout and hero → active-chat transition on a small Android viewport.
- [ ] Verify `reducedMotion` suppresses continuous character animation loops on device.

---

## 6. Recommendation for Next Milestone

Fix the **P1 `accessibilityLabel`** on `HomeScreen`'s `CompanionStage`, then either commit/push all pending 2.9.5A–2.9.6C changes or proceed to **Phase 3 (`PlanScreen` milestone moments & `ActivityScreen` empty states)**.
