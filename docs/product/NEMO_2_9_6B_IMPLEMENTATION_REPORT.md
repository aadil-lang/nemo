# Nemo 2.9.6B — Calm Companion Stage: Home & Nemo Implementation Report

**Date:** 2026-12-19  
**Baseline:** [NEMO_2_9_6A_CHARACTER_EXPERIENCE_AUDIT.md](file:///c:/Projects/Nemo/docs/product/NEMO_2_9_6A_CHARACTER_EXPERIENCE_AUDIT.md)  
**Scope:** Shared `CompanionStage` component integrated into `NemoScreen` (hero empty/greeting state) and `HomeScreen` (contextual speech-bubble strip).

---

## 1. Files Changed

- **Created:** `src/components/CompanionStage.tsx`
- **Modified:** `src/screens/NemoScreen.tsx`
- **Modified:** `src/screens/HomeScreen.tsx`
- **Created:** `docs/product/NEMO_2_9_6B_IMPLEMENTATION_REPORT.md`

---

## 2. Shared Component Architecture (`CompanionStage.tsx`)

- Reuses `NemoCharacter` and `useCharacterMotionController` without adding a parallel animation system or new dependencies.
- Supports two variants:
  - `variant="hero"` (`presentation="full"`, `128px`) — Soft Mint tonal stage, centered title/subtitle, speech bubble, and starter-suggestion slot.
  - `variant="strip"` (`presentation="compact"`, `56px`) — Soft Mint tonal stage, rounded speech bubble, contextual takeaway, and optional `Pressable` wrapper with `accessibilityRole="button"`.
- Uses `theme.colors.*` and `theme.radius.card` for light/dark theme parity and inherits `reducedMotion` from `NemoCharacter`.

---

## 3. Before / After

- **NemoScreen:**
  - *Before:* Empty/greeting state used a plain `Card` with text and compact `NemoCharacter` only in the top header row.
  - *After:* When `!hasConversation`, displays `CompanionStage` (`variant="hero"`) with live `activeState` (`listening`, `thinking`, `idle`, `happy`, `concerned`) and contextual speech-bubble copy (`"Listening to your voice note..."`, `"Thinking through your financial picture..."`, `"Your money. Understood."`). Once conversation begins, the compact `identityRow` stays primary so messages and the multiline composer keep full vertical space.
- **HomeScreen:**
  - *Before:* Bare `<Pressable><NemoCharacter presentation="compact" ... /></Pressable>`.
  - *After:* `CompanionStage` (`variant="strip"`) pairing `contextualNemoState` with a framed speech-bubble takeaway (preserving `availableToSpend.sufficiencyStatus === 'insufficient'` messaging and tap-to-open-Nemo navigation).

---

## 4. Safety & Verification

- Preserved: `MoneyFlowSummary`, segment-aware `Activity` navigation, offline snapshot banners, multiline composer, auto-draft persistence, voice transcription review, explicit proposal approval, and all `financeEngine.ts` calculations.
- No changes to `Activity`, `Plan`, `Profile`, backend, Supabase schema, or LangGraph.
- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **125 passed, 0 failed, 6 skipped** (131 total; exit `0`; 6 skipped are gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
- **Remaining Limitation:** Physical-device / emulator visual screenshot verification for `CompanionStage` has not been performed yet.
