import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { NemoState } from '../types/domain';
import { NemoCharacter } from './NemoCharacter';

interface CompanionStageProps {
  variant: 'hero' | 'strip';
  state?: NemoState;
  title?: string;
  subtitle?: string;
  message?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
  children?: React.ReactNode;
}

/**
 * Shared Calm Companion Stage composition used on Nemo (hero) and Home (strip).
 * Reuses NemoCharacter and existing theme tokens without adding a parallel
 * animation system or altering financial/approval state.
 */
export function CompanionStage({
  variant,
  state = 'idle',
  title,
  subtitle,
  message,
  onPress,
  accessibilityLabel,
  children,
}: CompanionStageProps) {
  const { theme } = useTheme();

  if (variant === 'hero') {
    return (
      <View
        style={[
          styles.heroStage,
          {
            backgroundColor: theme.colors.primaryTint,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.card,
          },
        ]}
      >
        <NemoCharacter state={state} presentation="full" />
        {title ? (
          <Text style={[theme.typography.h2, styles.heroTitle]}>{title}</Text>
        ) : null}
        {subtitle ? (
          <Text
            style={[
              theme.typography.body,
              styles.heroSubtitle,
              { color: theme.colors.textSecondary },
            ]}
          >
            {subtitle}
          </Text>
        ) : null}
        {message ? (
          <View
            style={[
              styles.speechBubble,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[theme.typography.caption, { color: theme.colors.textPrimary, textAlign: 'center' }]}>
              {message}
            </Text>
          </View>
        ) : null}
        {children ? <View style={styles.heroChildren}>{children}</View> : null}
      </View>
    );
  }

  const stripBody = (
    <View
      style={[
        styles.stripStage,
        {
          backgroundColor: theme.colors.primaryTint,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.card,
        },
      ]}
    >
      <NemoCharacter state={state} presentation="compact" />
      <View
        style={[
          styles.stripBubble,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        {title ? (
          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '700', marginBottom: 2 }]}>
            {title}
          </Text>
        ) : null}
        {message ? (
          <Text style={[theme.typography.caption, { color: theme.colors.textPrimary }]}>
            {message}
          </Text>
        ) : null}
        {children}
      </View>
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title ?? 'Open Nemo'}
      >
        {stripBody}
      </Pressable>
    );
  }

  return stripBody;
}

const styles = StyleSheet.create({
  heroStage: {
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 20,
    alignItems: 'center',
    gap: 10,
  },
  heroTitle: {
    textAlign: 'center',
    marginTop: 4,
  },
  heroSubtitle: {
    textAlign: 'center',
  },
  speechBubble: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 4,
    maxWidth: '100%',
  },
  heroChildren: {
    width: '100%',
    gap: 8,
    marginTop: 6,
  },
  stripStage: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    padding: 12,
  },
  stripBubble: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
});
