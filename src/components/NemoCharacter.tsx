import React from 'react';
import { Animated, Image, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { NemoPresentation, NemoState } from '../types/domain';
import {
  CelebrationBurst,
  CharacterHalo,
  ListeningWaveform,
  ThinkingIndicator,
  useCharacterMotionController,
} from './character/CharacterEffects';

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

export function NemoCharacter({
  state = 'idle',
  presentation = 'compact',
  message,
  accessibilityLabel,
}: NemoCharacterProps) {
  const { theme, reducedMotion } = useTheme();
  const { spec, translateY, rotate, scale, pulseProgress } =
    useCharacterMotionController(state, reducedMotion);

  const size = SIZE_MAP[presentation];
  const source = spec.useJarAsset ? NEMO_JAR : NEMO_WAVE;

  const ringColor =
    state === 'concerned'
      ? theme.colors.attentionAccent
      : state === 'listening'
        ? theme.colors.primary
        : state === 'celebrating'
          ? theme.colors.attentionAccent
          : state === 'happy'
            ? theme.colors.primary
            : theme.colors.border;

  const haloBg =
    state === 'concerned'
      ? theme.colors.attentionBg
      : state === 'celebrating' || state === 'happy'
        ? theme.colors.positiveBg
        : theme.colors.primaryTint;

  const haloRingColor =
    state === 'listening' || state === 'happy'
      ? theme.colors.primary
      : theme.colors.borderStrong;

  const avatarFrameSize = size + 10;

  return (
    <View
      style={[
        styles.wrapper,
        presentation === 'compact' ? styles.wrapperRow : styles.wrapperCol,
      ]}
      accessible
      accessibilityLabel={accessibilityLabel ?? `Nemo character is ${spec.badge}`}
    >
      <View
        style={[
          styles.avatarContainer,
          {
            width: avatarFrameSize,
            height: avatarFrameSize,
          },
        ]}
      >
        {spec.showHalo ? (
          <CharacterHalo
            size={size}
            color={haloRingColor}
            pulseProgress={pulseProgress}
            reducedMotion={reducedMotion}
            strong={state === 'listening'}
          />
        ) : null}

        {spec.showSparkles ? (
          <CelebrationBurst
            size={size}
            pulseProgress={pulseProgress}
            reducedMotion={reducedMotion}
            celebrating={spec.showCelebrationBurst}
          />
        ) : null}

        <Animated.View
          style={[
            styles.characterCircle,
            {
              width: avatarFrameSize,
              height: avatarFrameSize,
              borderRadius: avatarFrameSize / 2,
              backgroundColor: haloBg,
              borderColor: ringColor,
              borderWidth: state === 'concerned' || state === 'listening' ? 1.5 : 1,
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

        {spec.showThinkingDots ? (
          <ThinkingIndicator
            color={theme.colors.primary}
            backgroundColor={theme.colors.surface}
            borderColor={ringColor}
            reducedMotion={reducedMotion}
          />
        ) : null}

        {spec.showWaveform ? (
          <ListeningWaveform
            color={theme.colors.primary}
            backgroundColor={theme.colors.surface}
            borderColor={ringColor}
            reducedMotion={reducedMotion}
          />
        ) : null}

        {spec.showConcernedAccent ? (
          <View
            style={[
              styles.stateChip,
              {
                backgroundColor: theme.colors.attentionBg,
                borderColor: theme.colors.attentionAccent,
              },
            ]}
          >
            <Text style={[styles.stateChipText, { color: theme.colors.attentionText }]}>
              !
            </Text>
          </View>
        ) : null}

        {state === 'celebrating' ? (
          <View
            style={[
              styles.stateChip,
              {
                backgroundColor: theme.colors.attentionBg,
                borderColor: theme.colors.attentionAccent,
              },
            ]}
          >
            <Text style={[styles.stateChipText, { color: theme.colors.attentionText }]}>
              ★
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
          <Text
            style={[
              theme.typography.caption,
              {
                color:
                  state === 'concerned'
                    ? theme.colors.attentionText
                    : theme.colors.primary,
                fontWeight: '600',
              },
            ]}
          >
            Nemo · {spec.badge}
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
  characterCircle: {
    alignItems: 'center',
    justifyContent: 'center',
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
