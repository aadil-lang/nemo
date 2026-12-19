# Nemo — Motion & Interaction System

**Technology:** React Native `Animated` + `react-native-svg` (preserving existing `nemoCharacterMotion.ts` and `CharacterEffects.tsx` without adding Rive/Lottie).

---

## 1. Motion Principles

- **Purposeful, Never Blocking:** Animations must never delay financial actions, proposal confirmation, or navigation.
- **Reduced Motion:** Every continuous loop (idle breathing, halo, waveform) and spring transition must respect `AccessibilityInfo.isReduceMotionEnabled` (`getNemoStateMotionSpec` with `reducedMotion: true`).

---

## 2. Motion Specifications

| Surface / Event | Motion Behaviour | Reduced-Motion Alternative |
| :--- | :--- | :--- |
| **App Entry / Welcome** | Gentle fade + upward settle of `nemo-wave.png`. | Instant opacity/position. |
| **Screen Transitions** | Subtle 180–220ms cross-fade / horizontal slide. | Instant switch. |
| **Financial Numbers** | Smooth count-up/cross-fade on `Home` & `Plan` updates. | Immediate value update. |
| **Chart Exploration** | Animated `BudgetRingChart` arc sweep (350ms ease-out). | Static final arc. |
| **Goal Progress** | Progress bar fill + `celebrating` (`nemo-jar.png`) only on milestone crossings (`shouldTriggerGoalCelebration`). | Static bar + static badge. |
| **Nemo Character States** | `idle` (gentle float), `happy` (bounce + sparkles), `thinking` (tilt + dots), `listening` (pulsing halo + waveform), `concerned` (amber accent), `celebrating` (jar + burst). | Static state pose + static indicator. |
| **Proposal Review & Act** | Clear pending card settle; immediate spinner → confirmed state without celebratory delay. | Instant state transition. |
