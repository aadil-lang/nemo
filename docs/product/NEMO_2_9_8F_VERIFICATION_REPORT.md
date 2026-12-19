# Nemo 2.9.8F — Unified What If? Verification Report

**Date:** 2026-12-19  
**Targets:** `src/components/CashFlowWhatIfCard.tsx`, `src/screens/PlanScreen.tsx`, Goal & Budget What If? simulators.

---

## 1. Verification Environment

- **Emulator:** `emulator-5554` (`device`) — installed `com.aadillang.Nemo` (`versionCode=1`, `versionName=1.0.0`, `lastUpdateTime=2026-12-18 22:03:31`, which predates 2.9.8E).
- **Physical Device:** Not attached / not tested in this run.

---

## 2. Narrow Defects Found & Fixed

1. **Breakdown Truncation (`CashFlowWhatIfCard.tsx`):** `.slice(0, 6)` hid months 7–24 (including potential `firstShortfallMonth > 6` and the final month). Updated to display all rows when `months <= 12`, and first 6 + `firstShortfallMonth` + final month when `months === 24`.
2. **Simultaneous Simulator Overlap (`PlanScreen.tsx`):** Tapping `Budgets` or `Goals` in the unified **WHAT IF? SCENARIOS** strip did not close `CashFlowWhatIfCard`. Added `setShowCashFlowWhatIf(false)` so only one simulator opens from the strip.

---

## 3. Verification Matrix

| Check | Result | Evidence | Outstanding Issue |
| :--- | :--- | :--- | :--- |
| **Starting balance & missing baseline** | **Pass (Source + Tests)** | `computeActualVerifiedBalance` + `insufficient_baseline` in `tests/cashFlowWhatIf.test.ts` | Needs on-device APK rebuild |
| **Duration options (3, 6, 12, 24)** | **Pass (Source)** | `DURATION_OPTIONS = [3, 6, 12, 24]` + updated breakdown filter | Needs on-device APK rebuild |
| **Chart common scale & zero line** | **Pass (Source)** | `Svg` polyline scales both baseline & scenario against shared `min`/`max` + `0` line | Needs on-device visual check |
| **Shortfall & one-time expense isolation** | **Pass (Automated Tests)** | `tests/cashFlowWhatIf.test.ts` | Needs on-device check |
| **Ask Nemo pre-fill (no auto-send)** | **Pass (Source)** | `openNemoWithPrompt` sets `pendingNemoPrompt` consumed into `input` | Needs on-device check |
| **Unified strip exclusivity** | **Fixed (Source)** | `setShowCashFlowWhatIf(false)` added on Budgets/Goals strip taps | Needs on-device check |
| **Interactive Emulator UI / TalkBack / Themes** | **Not Tested** | Installed APK on `emulator-5554` predates 2.9.8E (`2026-12-18 22:03:31`); no UI driver attached | Rebuild APK + manual/Maestro QA |
| **Physical Device** | **Not Tested** | No physical device connected | Test on phone after rebuild |

---

## 4. Automated Test Results

- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **139 passed, 0 failed, 6 skipped** (145 total; exit `0`; 6 skipped are gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
