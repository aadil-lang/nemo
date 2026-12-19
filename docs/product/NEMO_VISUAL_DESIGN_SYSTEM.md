# Nemo — Visual Design System

**Baseline:** `src/theme/tokens.ts`, `src/theme/ThemeContext.tsx`, [PRODUCT_CONSTITUTION.md](file:///c:/Projects/Nemo/docs/product/PRODUCT_CONSTITUTION.md)

---

## 1. Visual Direction: Calm Intelligence

- **Palette:**
  - Deep Forest (`#142322`) — primary text & high-contrast anchors
  - Soft Ivory (`#F7F8F4`) — primary canvas background
  - Nemo Teal (`#268C80`) — primary actions & active intelligence
  - Soft Mint (`#DDF1E9`) — positive financial states & verified surfaces
  - Warm Amber (`#F1C66D`) — attention, uncertainty, & projected/estimated badges
  - Soft Coral (`#EF8C79`) — negative financial states & over-budget alerts
- **Dark Mode:** Tokenized via `ThemeContext.tsx` so dark surfaces can be enabled without component rewrites.

---

## 2. Typography & Hierarchy

- **Primary Font:** `Plus Jakarta Sans` (headings, editorial insight titles, conversational bubbles).
- **Data Font:** `Inter` with `tabular-nums` for all monetary amounts, percentages, and dates.
- **Spacing & Radii:** 4 px spacing grid; 16–20 px card radius; ~14 px button radius; restrained borders over heavy drop shadows.

---

## 3. Official Character & Surface Rules

- **Assets:** Exclusively `assets/character/nemo-wave.png` and `assets/character/nemo-jar.png` via `NemoCharacter.tsx` across 6 states (`idle`, `happy`, `thinking`, `listening`, `concerned`, `celebrating`).
- **Surface Discipline:** Avoid generic banking card grids and decorative gradients; use layered tonal surfaces to separate **Verified** (Mint/Teal) from **Estimated/Projected** (Amber/neutral) figures.

---

## 4. Accessibility

- Minimum 44 × 44 px touch targets on all interactive controls (`composerVoiceButton`, `sendBtn`, `SegmentedControl`, `CategoryIconBadge`).
- Explicit `accessibilityRole` and `accessibilityLabel` on icon-only controls and chart summaries.
- Full `reducedMotion` support.
