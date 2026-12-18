import React, { useEffect, useRef, useState } from 'react';
import { Animated, AppState, AppStateStatus, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import {
  getNemoStateMotionSpec,
  NemoStateMotionSpec,
} from '../../services/character/nemoCharacterMotion';
import { useTheme } from '../../theme/ThemeContext';
import { NemoState } from '../../types/domain';

export function useAppActive(): boolean {
  const [isActive, setIsActive] = useState(() => AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      setIsActive(nextState === 'active');
    });
    return () => sub.remove();
  }, []);

  return isActive;
}

export interface CharacterMotionControllerResult {
  spec: NemoStateMotionSpec;
  translateY: Animated.AnimatedInterpolation<number>;
  rotate: Animated.AnimatedInterpolation<string>;
  scale: Animated.AnimatedInterpolation<number>;
  pulseProgress: Animated.Value;
  isAnimating: boolean;
}

export function useCharacterMotionController(
  state: NemoState,
  reducedMotion: boolean,
): CharacterMotionControllerResult {
  const isAppActive = useAppActive();
  const effectiveReduced = reducedMotion || !isAppActive;
  const spec = getNemoStateMotionSpec(state, effectiveReduced);

  const floatAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0)).current;
  const tiltAnim = useRef(new Animated.Value(0)).current;
  const pulseProgress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    floatAnim.stopAnimation();
    scaleAnim.stopAnimation();
    tiltAnim.stopAnimation();
    pulseProgress.stopAnimation();

    if (effectiveReduced) {
      floatAnim.setValue(0);
      scaleAnim.setValue(0);
      tiltAnim.setValue(0);
      pulseProgress.setValue(0);
      return;
    }

    const loops: Animated.CompositeAnimation[] = [];

    if (spec.floatAmplitude > 0 && spec.floatDurationMs > 0) {
      const floatLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(floatAnim, {
            toValue: 1,
            duration: spec.floatDurationMs,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(floatAnim, {
            toValue: 0,
            duration: spec.floatDurationMs,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ]),
      );
      loops.push(floatLoop);
      floatLoop.start();
    } else {
      floatAnim.setValue(0);
    }

    if (spec.scaleAmplitude > 0 && spec.scaleDurationMs > 0) {
      const scaleLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(scaleAnim, {
            toValue: 1,
            duration: spec.scaleDurationMs,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(scaleAnim, {
            toValue: 0,
            duration: spec.scaleDurationMs,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );
      loops.push(scaleLoop);
      scaleLoop.start();
    } else {
      scaleAnim.setValue(0);
    }

    if (spec.tiltDeg !== 0 && spec.tiltDurationMs > 0) {
      if (state === 'concerned') {
        const oneShot = Animated.timing(tiltAnim, {
          toValue: -1,
          duration: spec.tiltDurationMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        });
        oneShot.start();
        loops.push(oneShot);
      } else {
        const tiltLoop = Animated.loop(
          Animated.sequence([
            Animated.timing(tiltAnim, {
              toValue: 1,
              duration: spec.tiltDurationMs,
              easing: Easing.inOut(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.timing(tiltAnim, {
              toValue: -1,
              duration: spec.tiltDurationMs,
              easing: Easing.inOut(Easing.quad),
              useNativeDriver: true,
            }),
          ]),
        );
        loops.push(tiltLoop);
        tiltLoop.start();
      }
    } else {
      tiltAnim.setValue(0);
    }

    if (spec.showHalo || spec.showCelebrationBurst) {
      const haloLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseProgress, {
            toValue: 1,
            duration: Math.max(700, spec.scaleDurationMs || 1200),
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulseProgress, {
            toValue: 0,
            duration: Math.max(700, spec.scaleDurationMs || 1200),
            easing: Easing.in(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );
      loops.push(haloLoop);
      haloLoop.start();
    } else {
      pulseProgress.setValue(0);
    }

    return () => {
      for (const anim of loops) {
        anim.stop();
      }
      floatAnim.stopAnimation();
      scaleAnim.stopAnimation();
      tiltAnim.stopAnimation();
      pulseProgress.stopAnimation();
    };
  }, [
    state,
    effectiveReduced,
    spec.floatAmplitude,
    spec.floatDurationMs,
    spec.scaleAmplitude,
    spec.scaleDurationMs,
    spec.tiltDeg,
    spec.tiltDurationMs,
    spec.showHalo,
    spec.showCelebrationBurst,
    floatAnim,
    scaleAnim,
    tiltAnim,
    pulseProgress,
  ]);

  const translateY = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -spec.floatAmplitude],
  });

  const absTilt = Math.abs(spec.tiltDeg);
  const rotate = tiltAnim.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: [`-${absTilt}deg`, '0deg', `${absTilt}deg`],
  });

  const scale = scaleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1 + spec.scaleAmplitude],
  });

  return {
    spec,
    translateY,
    rotate,
    scale,
    pulseProgress,
    isAnimating: !effectiveReduced && spec.loopEnabled,
  };
}

interface CharacterHaloProps {
  size: number;
  color: string;
  pulseProgress: Animated.Value;
  reducedMotion: boolean;
  strong?: boolean;
}

export function CharacterHalo({
  size,
  color,
  pulseProgress,
  reducedMotion,
  strong = false,
}: CharacterHaloProps) {
  const haloSize = size + 22;
  const opacity = reducedMotion
    ? strong
      ? 0.35
      : 0.2
    : pulseProgress.interpolate({
        inputRange: [0, 1],
        outputRange: strong ? [0.55, 0.14] : [0.32, 0.1],
      });

  const scale = reducedMotion
    ? 1
    : pulseProgress.interpolate({
        inputRange: [0, 1],
        outputRange: [0.96, strong ? 1.12 : 1.06],
      });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.halo,
        {
          width: haloSize,
          height: haloSize,
          borderRadius: haloSize / 2,
          borderColor: color,
          borderWidth: strong ? 2 : 1.5,
          opacity,
          transform: [{ scale }],
        },
      ]}
    />
  );
}

interface ThinkingIndicatorProps {
  color: string;
  backgroundColor: string;
  borderColor: string;
  reducedMotion: boolean;
}

export function ThinkingIndicator({
  color,
  backgroundColor,
  borderColor,
  reducedMotion,
}: ThinkingIndicatorProps) {
  const isAppActive = useAppActive();
  const dot1 = useRef(new Animated.Value(0.4)).current;
  const dot2 = useRef(new Animated.Value(0.4)).current;
  const dot3 = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const dots = [dot1, dot2, dot3];
    for (const d of dots) d.stopAnimation();

    if (reducedMotion || !isAppActive) {
      for (const d of dots) d.setValue(0.85);
      return;
    }

    const anims = dots.map((dot, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(idx * 160),
          Animated.timing(dot, {
            toValue: 1,
            duration: 340,
            useNativeDriver: true,
          }),
          Animated.timing(dot, {
            toValue: 0.35,
            duration: 340,
            useNativeDriver: true,
          }),
          Animated.delay((2 - idx) * 160),
        ]),
      ),
    );

    for (const a of anims) a.start();
    return () => {
      for (const a of anims) a.stop();
    };
  }, [reducedMotion, isAppActive, dot1, dot2, dot3]);

  return (
    <View style={[styles.pillBadge, { backgroundColor, borderColor }]}>
      {[dot1, dot2, dot3].map((anim, idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.thinkingDot,
            {
              backgroundColor: color,
              opacity: anim,
              transform: [
                {
                  scale: anim.interpolate({
                    inputRange: [0.35, 1],
                    outputRange: [0.85, 1.15],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
}

interface ListeningWaveformProps {
  color: string;
  backgroundColor: string;
  borderColor: string;
  reducedMotion: boolean;
}

export function ListeningWaveform({
  color,
  backgroundColor,
  borderColor,
  reducedMotion,
}: ListeningWaveformProps) {
  const isAppActive = useAppActive();
  const bar1 = useRef(new Animated.Value(0.5)).current;
  const bar2 = useRef(new Animated.Value(0.9)).current;
  const bar3 = useRef(new Animated.Value(0.6)).current;

  useEffect(() => {
    const bars = [bar1, bar2, bar3];
    for (const b of bars) b.stopAnimation();

    if (reducedMotion || !isAppActive) {
      bar1.setValue(0.6);
      bar2.setValue(1);
      bar3.setValue(0.6);
      return;
    }

    const anims = bars.map((bar, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(idx * 110),
          Animated.timing(bar, {
            toValue: 1,
            duration: 280,
            useNativeDriver: true,
          }),
          Animated.timing(bar, {
            toValue: 0.4,
            duration: 280,
            useNativeDriver: true,
          }),
        ]),
      ),
    );

    for (const a of anims) a.start();
    return () => {
      for (const a of anims) a.stop();
    };
  }, [reducedMotion, isAppActive, bar1, bar2, bar3]);

  return (
    <View style={[styles.pillBadge, { backgroundColor, borderColor, gap: 3 }]}>
      {[bar1, bar2, bar3].map((anim, idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.waveBar,
            {
              backgroundColor: color,
              transform: [{ scaleY: anim }],
            },
          ]}
        />
      ))}
    </View>
  );
}

interface CelebrationBurstProps {
  size: number;
  pulseProgress: Animated.Value;
  reducedMotion: boolean;
  celebrating?: boolean;
}

export function CelebrationBurst({
  size,
  pulseProgress,
  reducedMotion,
  celebrating = false,
}: CelebrationBurstProps) {
  const { theme } = useTheme();
  const containerSize = size + 30;
  const opacity = reducedMotion
    ? 0.9
    : pulseProgress.interpolate({
        inputRange: [0, 1],
        outputRange: [0.65, 1],
      });
  const scale = reducedMotion
    ? 1
    : pulseProgress.interpolate({
        inputRange: [0, 1],
        outputRange: [0.95, 1.05],
      });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.burstOverlay,
        {
          width: containerSize,
          height: containerSize,
          opacity,
          transform: [{ scale }],
        },
      ]}
    >
      <Svg width={containerSize} height={containerSize} viewBox="0 0 100 100">
        {/* Top-right warm amber sparkle */}
        <Path
          d="M82 12 L84 18 L90 20 L84 22 L82 28 L80 22 L74 20 L80 18 Z"
          fill={theme.colors.attentionAccent}
        />
        {/* Top-left mint/teal sparkle */}
        <Path
          d="M16 18 L17.5 22 L21.5 23.5 L17.5 25 L16 29 L14.5 25 L10.5 23.5 L14.5 22 Z"
          fill={theme.colors.primary}
        />
        {celebrating ? (
          <>
            <Circle cx="24" cy="82" r="3" fill={theme.colors.attentionAccent} />
            <Circle cx="84" cy="76" r="2.8" fill={theme.colors.negativeAccent} />
            <Rect
              x="72"
              y="84"
              width="5"
              height="5"
              rx="1"
              fill={theme.colors.primary}
            />
            <Rect
              x="12"
              y="56"
              width="4.5"
              height="4.5"
              rx="1"
              fill={theme.colors.attentionAccent}
            />
          </>
        ) : null}
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  halo: {
    position: 'absolute',
  },
  burstOverlay: {
    position: 'absolute',
  },
  pillBadge: {
    position: 'absolute',
    bottom: -3,
    right: -6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minHeight: 18,
    borderRadius: 999,
    borderWidth: 1,
  },
  thinkingDot: {
    width: 4.5,
    height: 4.5,
    borderRadius: 999,
  },
  waveBar: {
    width: 3,
    height: 11,
    borderRadius: 999,
  },
});
