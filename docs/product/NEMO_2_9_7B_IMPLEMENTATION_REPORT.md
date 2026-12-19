# Nemo 2.9.7B — Plan Connected Experience & Conditional Coaching Report

**Date:** 2026-12-19  
**Baseline:** [NEMO_2_9_7A_PLAN_EXPERIENCE_AUDIT.md](file:///c:/Projects/Nemo/docs/product/NEMO_2_9_7A_PLAN_EXPERIENCE_AUDIT.md)

---

## 1. Files Changed

- `src/services/character/nemoCharacterMotion.ts` — added `selectPlanCoachingStrip({ celebrationMsg, overBudgetCategories })` (priority: `over_budget` → `concerned` with grounded prompt; else `celebrationMsg` → `celebrating`; else `null`).
- `src/store/NemoStoreContext.tsx` — added `pendingNemoPrompt`, `openNemoWithPrompt(prompt)`, and `clearPendingNemoPrompt()` (mirrors `openActivityWithFilter`, never auto-sends).
- `src/screens/NemoScreen.tsx` — consumes `pendingNemoPrompt` into the composer `input` without auto-submitting and clears it immediately.
- `src/screens/PlanScreen.tsx` — replaced the standalone milestone `StateBanner` with conditional `CompanionStage` (`variant="strip"`) driven by `selectPlanCoachingStrip`, and added `Expenses` (`openActivityWithFilter('expenses')`) and contextual `Ask Nemo` (`openNemoWithPrompt(...)`) actions on category budget cards.
- `tests/characterMotion.test.ts` — added test for `selectPlanCoachingStrip` idle hiding, priority (`concerned` over `celebrating`), and grounded prompt generation.
- `docs/product/NEMO_2_9_7B_IMPLEMENTATION_REPORT.md` — this report.

---

## 2. Safety & Verification

- Preserved: `financeEngine.ts` ownership, minor-unit math, refund/transfer/savings rules, explicit proposal approval, offline continuity, and account isolation.
- No changes to backend, Supabase schema, LangGraph, RPCs, or dependencies.
- `npx tsc --noEmit`: Passed (exit `0`).
- `npm test`: **128 passed, 0 failed, 6 skipped** (134 total; exit `0`; 6 skipped are gated on `NEMO_PG_DOCKER_TEST=1` and `.env.test.local`).
- **Remaining Device Verification:** Test Plan → Activity (`expenses`) and Plan → Nemo (pre-filled composer) handoffs, TalkBack announcement on the conditional `CompanionStage`, and `reducedMotion` on `emulator-5554` / physical device.
