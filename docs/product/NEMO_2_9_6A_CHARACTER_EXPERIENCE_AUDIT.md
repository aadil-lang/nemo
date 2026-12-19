# Nemo 2.9.6A — Character-Forward Experience Audit

**Date:** 2026-12-19  
**Audit Type:** Read-only product and source-code audit (no application code, assets, dependencies, or backend behavior modified).  
**Core Promise:** **Your money. Understood.**

---

## 1. Current-State Findings

The technical foundation for an expressive, event-driven character **already exists**, but its UI integration is underutilized:
- `src/components/NemoCharacter.tsx` supports the official assets (`assets/character/nemo-wave.png` and `assets/character/nemo-jar.png`) across 6 states (`idle`, `happy`, `thinking`, `listening`, `concerned`, `celebrating`).
- `src/services/character/nemoCharacterMotion.ts` exports `resolveNemoStateForEvent`, `selectDashboardNemoState`, `selectChatNemoState`, `selectPlanNemoState`, `shouldTriggerGoalCelebration`, and `getNemoStateMotionSpec` with `reducedMotion` support.
- `App.tsx` now provides a floating pill bottom tab bar (`borderRadius: 28`, `Nemo Teal` active pill) and `fadeAnim` + `slideAnim` tab transitions.
- **Root UX Gap:** Every primary tab (`Home`, `Activity`, `Plan`, `Nemo`, `Profile`) currently renders `NemoCharacter` at `presentation="compact"` — including **`NemoScreen.tsx`** (lines 245 & 292). Only `OnboardingScreen.tsx` (line 332) uses a larger presentation (`presentation="onboarding"`).

---

## 2. Screen-by-Screen Assessment

| Tab | Current Character Usage | Emotional Experience | Key Character-Forward Opportunity |
| :--- | :--- | :--- | :--- |
| **Home — Understand** | `selectDashboardNemoState` at line 108; rendered compact at line 359. | Calm but boxed; feels like a standard card dashboard with a small mascot icon. | Integrate Nemo directly into a **Soft Mint / Nemo Teal Financial Position hero stage** with a speech-bubble contextual takeaway. |
| **Activity — Review** | `globalNemoState` fallback; rendered compact at line 285. | Functional timeline; little emotional warmth on empty or milestone days. | Keep timeline rows clean; bring Nemo forward in **empty states, no-match searches, and spending/savings summary headers**. |
| **Plan — Plan** | `selectPlanNemoState` at line 272; rendered compact at line 271. | Structured segmented views (`Budgets`, `Goals`, `Accounts & Income`); low celebration feel. | Pair `nemo-jar.png` with **real goal milestone crossings** (`shouldTriggerGoalCelebration`) and a compact coaching strip above `BudgetRingChart`. |
| **Nemo — Reason & Act** | `selectChatNemoState` at line 152; rendered compact at lines 245 & 292. | **Biggest missed opportunity:** The dedicated companion tab uses the same compact size as `Profile`. | Upgrade the empty/greeting state to a **full/hero Nemo stage** (`thinking`, `listening` with waveform, `happy` on confirmed actions) above the simplified multiline composer. |
| **Profile — Control** | Static `state="idle"`, `presentation="compact"` at line 84. | Calm and trustworthy (appropriate). | **Keep minimal.** No decorative mascot expansion in settings/privacy rows. |

---

## 3. Character-System & Visual Identity Assessment

- **Assets Preserved:** `assets/character/nemo-wave.png` and `assets/character/nemo-jar.png` — sufficient for a cohesive experience using scale, halo, tilt, sparkles, and waveform effects (`CharacterEffects.tsx`) without adding Rive/Lottie or generating new mascots.
- **Design Tokens (`src/theme/tokens.ts`):** Already defines `colors`, `radius`, `spacing` (4px grid), `MOTION_TOKENS`, and light/dark theme parity.
- **Consistency Gaps:**
  1. `presentation="compact"` is overused across tabs with very different emotional roles.
  2. Standard `Card` borders flatten the visual hierarchy between verified hero figures, Nemo's voice, and secondary lists.
  3. `Home` → `Activity` now has segment-aware filtering (`2.9.5A.1`), while `Plan` → `Nemo` and `Home` insight → `Nemo` can be tightened into the same companion loop.

---

## 4. Recommended Cohesive Direction: *Calm Companion Stage*

Use **one personality** (warm, calm, encouraging, honest about uncertainty) with **three deliberate scale tiers**:
1. **Hero Stage** — `Auth/Welcome`, `Onboarding`, and `Nemo` empty/active-listening header.
2. **Contextual Companion Strip (Speech Bubble + Character)** — `Home` Financial Position header and `Plan` milestone/coach banner.
3. **Calm Minimal Presence** — `Activity` empty/filter states and `Profile` header.

Experience loop: **`Understand → Review → Plan → Reason → Act`** — Nemo reacts *only* to real states (e.g., `listening` only during active recording, `celebrating` only when `shouldTriggerGoalCelebration` fires, `concerned` only on real budget/cash warnings).

---

## 5. Phased Implementation Roadmap

### Phase 1 — Nemo Tab Hero Stage & Speech Bubble (`NemoScreen.tsx`) *(Highest Impact)*
- **Changes:** Promote Nemo's greeting/listening/thinking header in `NemoScreen.tsx` from `compact` to a richer stage using existing `nemo-wave.png` / `CharacterEffects.tsx`; pair with tappable starter chips and proposal confirmation reactions.
- **Safeguards:** Preserve multiline composer, auto-draft persistence, explicit approval boundary, and `reducedMotion`.

### Phase 2 — Home Hero Stage Integration (`HomeScreen.tsx`)
- **Changes:** Unify the greeting, `NemoCharacter`, and Financial Position verified-cash headline into a signature layered tonal hero surface (Soft Mint / Nemo Teal), keeping `MoneyFlowSummary` and `BudgetRingChart` grounded below.
- **Safeguards:** Verified cash vs. projected allowance distinction and `cached_offline` banner remain unmistakable.

### Phase 3 — Plan Goal Storytelling & Activity Empty States (`PlanScreen.tsx`, `ActivityScreen.tsx`)
- **Changes:** Highlight real `nemo-jar.png` milestone moments in `Plan → Goals`; add friendly Nemo empty/no-results states in `Activity`.
- **Safeguards:** No fabricated progress or arbitrary celebrations.

---

## 6. Recommended First Implementation Milestone

**Start with Phase 1 (`NemoScreen.tsx` Hero Stage)** paired with **Phase 2 (`HomeScreen.tsx` Hero Stage)** — these two screens define the user's first impression and daily loop with the highest visual/emotional impact per line changed.
