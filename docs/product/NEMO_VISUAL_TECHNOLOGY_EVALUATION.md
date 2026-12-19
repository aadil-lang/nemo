# Nemo — Visual Technology Evaluation

**Date:** 2026-12-18  
**Installed Stack:** Expo SDK `~58.1.3`, React Native `0.88.2`, `react-native-svg` `15.16.0`, React Native `Animated`  
**Prototypes:** `src/prototypes/visual-evaluation/` (`syntheticData.ts`, `PrototypeA.tsx`, `PrototypeB.tsx`)

---

## 1. Dependency Compatibility & Android Build Findings

- **Current Stack:** `react-native-reanimated` and `@shopify/react-native-skia` are **not installed** in `package.json`.
- **Android Build Context:** Nemo's Windows Android release build already required a `MAX_PATH` workaround (`plugins/withAndroidWindowsBuildPaths.js` setting `C:/n` and `-DCMAKE_OBJECT_PATH_MAX=180`) to compile C++/CMake codegen for 4 ABIs (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`).
- **Native Overhead:** Adding `react-native-reanimated` (C++ JSI/worklets) and `@shopify/react-native-skia` (prebuilt Skia C++ binaries) increases APK size, native CMake build complexity, and Windows `MAX_PATH` risk.

---

## 2. Architecture Comparison

| Criterion | Prototype A (`RN Animated` + `react-native-svg`) | Prototype B (`Reanimated` + `Skia`) |
| :--- | :--- | :--- |
| **Visual Flexibility** | High for ring charts, bars, timelines, and layered surfaces. | Highest for custom shaders, fluid particle/canvas effects. |
| **Animation Quality** | Smooth for `useNativeDriver: true` transforms/opacity; JS-driven for SVG `strokeDashoffset`. | 60/120fps UI-thread worklets for layout, gestures, and canvas. |
| **Interaction** | Tap/press drill-downs work cleanly; pan/scrubbing gestures are basic. | Superior for continuous chart scrubbing and gesture-driven simulations. |
| **Accessibility** | Native `accessibilityLabel` on `Svg` and `Pressable` elements. | Skia `<Canvas>` requires manual semantic overlay views for screen readers. |
| **Compatibility & Risk** | **Zero** new native dependencies; release APK already verified. | Requires new native C++ modules and full Android release rebuild/verification. |
| **Engineering Effort** | Low; reuses `BudgetRingChart`, `nemoCharacterMotion.ts`, and `CharacterEffects.tsx`. | High; introduces worklet/Babel config and Skia accessibility wrappers. |

---

## 3. Conclusion

**1. Keep Animated + SVG.**

- **Evidence:** `PrototypeA.tsx` drives an animated SVG `AnimatedCircle` arc with `AccessibilityInfo` reduced-motion support, unmount cleanup (`anim.stop()`), and native `accessibilityLabel` summaries—without adding C++ JSI/Skia native dependencies or risking Windows `MAX_PATH` / 4-ABI release-build regressions.
- **Future Trigger:** Re-evaluate `react-native-reanimated` selectively only if P2 (*Future Simulator*) requires continuous UI-thread gesture scrubbing.
