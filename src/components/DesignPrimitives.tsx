import * as Haptics from 'expo-haptics';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { DataProvenance } from '../types/domain';

export function triggerCalmHaptic(kind: 'light' | 'success' | 'warning' = 'light') {
  if (Platform.OS === 'web') return;
  try {
    if (kind === 'success') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (kind === 'warning') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch {
    // ignore on unsupported devices
  }
}

export function Card({
  children,
  style,
  tone = 'default',
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: 'default' | 'mint' | 'amber' | 'coral' | 'elevated';
}) {
  const { theme } = useTheme();
  const bgMap = {
    default: theme.colors.surface,
    mint: theme.colors.positiveBg,
    amber: theme.colors.attentionBg,
    coral: theme.colors.negativeBg,
    elevated: theme.colors.surfaceElevated,
  };

  return (
    <View
      style={[
        styles.card,
        theme.shadows.card,
        {
          backgroundColor: bgMap[tone],
          borderColor: theme.colors.border,
          borderRadius: theme.radius.card,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function PrimaryButton({
  title,
  onPress,
  disabled,
  loading,
  variant = 'primary',
  style,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  style?: StyleProp<ViewStyle>;
}) {
  const { theme, reducedMotion } = useTheme();
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const animatePress = (toValue: number) => {
    if (reducedMotion || disabled || loading) {
      scaleAnim.setValue(1);
      return;
    }
    Animated.timing(scaleAnim, {
      toValue,
      duration: theme.motion.fast,
      useNativeDriver: true,
    }).start();
  };

  const bg =
    variant === 'primary'
      ? theme.colors.primary
      : variant === 'secondary'
        ? theme.colors.primaryTint
        : variant === 'danger'
          ? theme.colors.negativeBg
          : 'transparent';

  const fg =
    variant === 'primary'
      ? theme.colors.primaryText
      : variant === 'danger'
        ? theme.colors.negativeText
        : theme.colors.primary;

  const borderColor =
    variant === 'ghost'
      ? theme.colors.borderStrong
      : variant === 'danger'
        ? theme.colors.negativeAccent
        : 'transparent';

  return (
    <Animated.View style={[{ transform: [{ scale: scaleAnim }] }, style]}>
      <Pressable
        onPressIn={() => animatePress(theme.motion.pressScale)}
        onPressOut={() => animatePress(1)}
        onPress={() => {
          if (!disabled && !loading) {
            triggerCalmHaptic('light');
            onPress();
          }
        }}
        disabled={disabled || loading}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ disabled: Boolean(disabled || loading) }}
        style={({ pressed }) => [
          styles.button,
          {
            backgroundColor: bg,
            borderColor,
            borderWidth: variant === 'ghost' || variant === 'danger' ? 1 : 0,
            borderRadius: theme.radius.button,
            opacity: disabled ? 0.45 : pressed ? 0.9 : 1,
          },
        ]}
      >
        {loading ? (
          <ActivityIndicator color={fg} size="small" />
        ) : (
          <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>
        )}
      </Pressable>
    </Animated.View>
  );
}

export function TertiaryButton({
  title,
  onPress,
  disabled,
  accessibilityHint,
  style,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();

  return (
    <Pressable
      onPress={() => {
        if (!disabled) {
          triggerCalmHaptic('light');
          onPress();
        }
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled) }}
      hitSlop={6}
      style={({ pressed }) => [
        styles.tertiaryButton,
        { opacity: disabled ? 0.45 : pressed ? 0.65 : 1 },
        style,
      ]}
    >
      <Text style={[theme.typography.bodyMedium, { color: theme.colors.primary }]}>{title}</Text>
    </Pressable>
  );
}

export function SelectableChip({
  label,
  selected,
  onPress,
  accessibilityLabel,
  disabled,
  style,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled: Boolean(disabled) }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.chip,
        {
          minHeight: theme.interaction.minTarget,
          paddingHorizontal: 12,
          backgroundColor: selected ? theme.colors.primaryTint : theme.colors.background,
          borderColor: selected ? theme.colors.primary : theme.colors.border,
          opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
        },
        style,
      ]}
    >
      <Text
        style={[
          theme.typography.caption,
          { color: selected ? theme.colors.primary : theme.colors.textSecondary, fontWeight: selected ? '700' : '400' },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const PROVENANCE_CONFIG: Record<
  DataProvenance,
  { label: string; tone: 'mint' | 'amber' | 'neutral' }
> = {
  verified: { label: 'Verified', tone: 'mint' },
  user_entered: { label: 'Entered by you', tone: 'neutral' },
  imported: { label: 'Imported PDF', tone: 'amber' },
  calculated: { label: 'Calculated', tone: 'mint' },
  estimated: { label: 'Estimated', tone: 'amber' },
};

export function ProvenanceBadge({ provenance }: { provenance: DataProvenance }) {
  const { theme } = useTheme();
  const cfg = PROVENANCE_CONFIG[provenance];
  const bg =
    cfg.tone === 'mint'
      ? theme.colors.positiveBg
      : cfg.tone === 'amber'
        ? theme.colors.attentionBg
        : theme.colors.surfaceElevated;
  const fg =
    cfg.tone === 'mint'
      ? theme.colors.positiveText
      : cfg.tone === 'amber'
        ? theme.colors.attentionText
        : theme.colors.textSecondary;

  return (
    <View style={[styles.badge, { backgroundColor: bg, borderColor: theme.colors.border }]}>
      <Text style={[styles.badgeText, { color: fg }]}>{cfg.label}</Text>
    </View>
  );
}

export function AnimatedProgressBar({
  pct,
  color,
  trackColor,
  height = 8,
}: {
  pct: number;
  color: string;
  trackColor?: string;
  height?: number;
}) {
  const { theme, reducedMotion } = useTheme();
  const safePct = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
  const widthAnim = useRef(new Animated.Value(safePct)).current;

  useEffect(() => {
    if (reducedMotion) {
      widthAnim.setValue(safePct);
      return;
    }
    Animated.timing(widthAnim, {
      toValue: safePct,
      duration: theme.motion.normal,
      useNativeDriver: false,
    }).start();
  }, [safePct, reducedMotion, widthAnim, theme.motion.normal]);

  const widthInterpolated = widthAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  return (
    <View
      style={{
        height,
        borderRadius: height / 2,
        backgroundColor: trackColor ?? theme.colors.trackBg,
        overflow: 'hidden',
      }}
    >
      <Animated.View
        style={{
          height: '100%',
          width: widthInterpolated,
          backgroundColor: color,
          borderRadius: height / 2,
        }}
      />
    </View>
  );
}

export function AnimatedNumber({
  value,
  formatter,
  style,
}: {
  value: number;
  formatter: (n: number) => string;
  style?: StyleProp<TextStyle>;
}) {
  const { theme, reducedMotion } = useTheme();
  const [displayValue, setDisplayValue] = useState(value);
  const previousRef = useRef(value);

  useEffect(() => {
    if (reducedMotion || Math.abs(value - previousRef.current) < 0.5) {
      previousRef.current = value;
      setDisplayValue(value);
      return;
    }

    const start = previousRef.current;
    const diff = value - start;
    const duration = 360;
    const startTime = Date.now();
    let frameId: ReturnType<typeof requestAnimationFrame>;

    const tick = () => {
      const elapsed = Date.now() - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayValue(start + diff * eased);
      if (t < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        previousRef.current = value;
        setDisplayValue(value);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value, reducedMotion]);

  return (
    <Text style={[theme.typography.numeric, style]}>
      {formatter(displayValue)}
    </Text>
  );
}

export function StateBanner({
  kind,
  title,
  message,
  actionLabel,
  onAction,
}: {
  kind: 'loading' | 'empty' | 'success' | 'error' | 'attention';
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { theme } = useTheme();
  const tone =
    kind === 'success'
      ? 'mint'
      : kind === 'error'
        ? 'coral'
        : kind === 'attention'
          ? 'amber'
          : 'elevated';

  const titleColor =
    kind === 'error'
      ? theme.colors.negativeText
      : kind === 'attention'
        ? theme.colors.attentionText
        : kind === 'success'
          ? theme.colors.positiveText
          : theme.colors.textPrimary;

  return (
    <Card tone={tone} style={styles.stateBanner}>
      <View style={styles.stateBannerHeader}>
        {kind === 'loading' ? <ActivityIndicator size="small" color={theme.colors.primary} /> : null}
        <Text style={[theme.typography.h3, { color: titleColor }]}>{title}</Text>
      </View>
      <Text style={[theme.typography.body, { color: theme.colors.textSecondary, marginTop: 4 }]}>
        {message}
      </Text>
      {actionLabel && onAction ? (
        <PrimaryButton
          title={actionLabel}
          onPress={onAction}
          variant="secondary"
          style={{ marginTop: 12, alignSelf: 'flex-start' }}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 16,
  },
  button: {
    minHeight: 46,
    paddingHorizontal: 18,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tertiaryButton: {
    minHeight: 44,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    minHeight: 44,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  stateBanner: {
    marginVertical: 6,
  },
  stateBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
