import React, { useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { NemoPresentation, NemoState } from '../types/domain';

const NEMO_WAVE = require('../../assets/character/nemo-wave.png');
const NEMO_JAR = require('../../assets/character/nemo-jar.png');

interface NemoCharacterProps {
  state?: NemoState;
  presentation?: NemoPresentation;
  message?: string;
  accessibilityLabel?: string;
}

const SIZE_MAP: Record<NemoPresentation, number> = {
  compact: 56,
  onboarding: 152,
  full: 128,
};

const STATE_META: Record<
  NemoState,
  { badge: string; dotSymbol: string; useJar: boolean }
> = {
  idle: { badge: 'Calm & ready', dotSymbol: '', useJar: false },
  happy: { badge: 'Happy', dotSymbol: '✨', useJar: false },
  thinking: { badge: 'Thinking...', dotSymbol: '•••', useJar: false },
  listening: { badge: 'Listening...', dotSymbol: '(( ))', useJar: false },
  concerned: { badge: 'Needs attention', dotSymbol: '!', useJar: false },
  celebrating: { badge: 'Milestone reached', dotSymbol: '★', useJar: true },
};

export function NemoCharacter({
  state = 'idle',
  presentation = 'compact',
  message,
  accessibilityLabel,
}: NemoCharacterProps) {
  const { theme, reducedMotion } = useTheme();
  const [osReduced, setOsReduced] = React.useState(false);

  const floatAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const tiltAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((enabled) => setOsReduced(Boolean(enabled)))
      .catch(() => {});
  }, []);

  const disableMotion = reducedMotion || osReduced;

  useEffect(() => {
    floatAnim.stopAnimation();
    pulseAnim.stopAnimation();
    tiltAnim.stopAnimation();

    if (disableMotion) {
      floatAnim.setValue(0);
      pulseAnim.setValue(0);
      tiltAnim.setValue(0);
      return;
    }

    if (state === 'idle' || state === 'happy') {
      const dur = state === 'happy' ? 1100 : 1900;
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(floatAnim, {
            toValue: 1,
            duration: dur,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(floatAnim, {
            toValue: 0,
            duration: dur,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ]),
      );
      loop.start();
      return () => loop.stop();
    }

    if (state === 'thinking') {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(tiltAnim, {
            toValue: 1,
            duration: 900,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(tiltAnim, {
            toValue: -1,
            duration: 900,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      );
      loop.start();
      return () => loop.stop();
    }

    if (state === 'listening' || state === 'celebrating') {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: state === 'celebrating' ? 700 : 850,
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 0,
            duration: state === 'celebrating' ? 700 : 850,
            easing: Easing.in(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );
      loop.start();
      return () => loop.stop();
    }

    if (state === 'concerned') {
      Animated.timing(tiltAnim, {
        toValue: -0.6,
        duration: 400,
        useNativeDriver: true,
      }).start();
    }
  }, [state, disableMotion, floatAnim, pulseAnim, tiltAnim]);

  const size = SIZE_MAP[presentation];
  const meta = STATE_META[state];
  const source = meta.useJar ? NEMO_JAR : NEMO_WAVE;

  const translateY = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, state === 'happy' ? -6 : -4],
  });

  const rotate = tiltAnim.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: ['-4deg', '0deg', '4deg'],
  });

  const scale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, state === 'celebrating' ? 1.06 : 1.03],
  });

  const ringColor =
    state === 'concerned'
      ? theme.colors.attentionAccent
      : state === 'listening'
        ? theme.colors.primary
        : state === 'celebrating'
          ? theme.colors.attentionAccent
          : theme.colors.border;

  const haloBg =
    state === 'concerned'
      ? theme.colors.attentionBg
      : state === 'celebrating' || state === 'happy'
        ? theme.colors.positiveBg
        : theme.colors.primaryTint;

  return (
    <View
      style={[
        styles.wrapper,
        presentation === 'compact' ? styles.wrapperRow : styles.wrapperCol,
      ]}
      accessible
      accessibilityLabel={accessibilityLabel ?? `Nemo character is ${meta.badge}`}
    >
      <View style={styles.avatarContainer}>
        {state === 'listening' && (
          <Animated.View
            style={[
              styles.listeningHalo,
              {
                width: size + 18,
                height: size + 18,
                borderRadius: (size + 18) / 2,
                borderColor: theme.colors.primary,
                opacity: pulseAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.55, 0.15],
                }),
                transform: [{ scale }],
              },
            ]}
          />
        )}
        <Animated.View
          style={[
            styles.characterCircle,
            {
              width: size + 10,
              height: size + 10,
              borderRadius: (size + 10) / 2,
              backgroundColor: haloBg,
              borderColor: ringColor,
              transform: [{ translateY }, { rotate }, { scale }],
            },
          ]}
        >
          <Image
            source={source}
            style={{ width: size, height: size }}
            resizeMode="contain"
          />
        </Animated.View>

        {meta.dotSymbol ? (
          <View
            style={[
              styles.stateChip,
              {
                backgroundColor:
                  state === 'concerned'
                    ? theme.colors.negativeBg
                    : state === 'celebrating'
                      ? theme.colors.attentionBg
                      : theme.colors.surface,
                borderColor: ringColor,
              },
            ]}
          >
            <Text
              style={[
                styles.stateChipText,
                {
                  color:
                    state === 'concerned'
                      ? theme.colors.negativeText
                      : theme.colors.textPrimary,
                },
              ]}
            >
              {meta.dotSymbol}
            </Text>
          </View>
        ) : null}
      </View>

      {message ? (
        <View
          style={[
            styles.messageBubble,
            presentation === 'compact' ? styles.messageCompact : styles.messageCentered,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.card,
            },
          ]}
        >
          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
            Nemo · {meta.badge}
          </Text>
          <Text style={[theme.typography.body, { marginTop: 2 }]}>{message}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
  },
  wrapperRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  wrapperCol: {
    flexDirection: 'column',
    gap: 12,
    alignItems: 'center',
  },
  avatarContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listeningHalo: {
    position: 'absolute',
    borderWidth: 2,
  },
  characterCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    overflow: 'hidden',
  },
  stateChip: {
    position: 'absolute',
    bottom: -2,
    right: -4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  stateChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  messageBubble: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  messageCompact: {
    flex: 1,
  },
  messageCentered: {
    width: '100%',
  },
});
