import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { formatMoney } from '../services/globalisation/locale';
import { useTheme } from '../theme/ThemeContext';
import { BudgetStatusItem, CurrencyCode } from '../types/domain';
import { ProvenanceBadge } from './DesignPrimitives';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function BudgetRingChart({
  budgetStatus,
  currency,
  locale,
  size = 132,
  strokeWidth = 12,
  onSetupPress,
}: {
  budgetStatus: BudgetStatusItem | null;
  currency: CurrencyCode;
  locale: string;
  size?: number;
  strokeWidth?: number;
  onSetupPress?: () => void;
}) {
  const { theme, reducedMotion } = useTheme();
  const progressAnim = useRef(new Animated.Value(0)).current;

  const isValid =
    budgetStatus !== null &&
    Number.isFinite(budgetStatus.budget.monthlyLimit) &&
    budgetStatus.budget.monthlyLimit > 0 &&
    Number.isFinite(budgetStatus.utilizationPct);

  const clampedRatio = isValid
    ? Math.max(0, Math.min(1, budgetStatus.utilizationPct / 100))
    : 0;

  useEffect(() => {
    if (reducedMotion) {
      progressAnim.setValue(clampedRatio);
      return;
    }
    Animated.timing(progressAnim, {
      toValue: clampedRatio,
      duration: theme.motion.slow,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [clampedRatio, reducedMotion, progressAnim, theme.motion.slow]);

  if (!isValid || !budgetStatus) {
    const radius = (size - strokeWidth) / 2;
    return (
      <View style={styles.emptyWrap}>
        <View style={[styles.ringContainer, { width: size, height: size }]}>
          <Svg width={size} height={size}>
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke={theme.colors.trackBg}
              strokeWidth={strokeWidth}
              strokeDasharray="6 6"
              fill="none"
            />
          </Svg>
          <View style={styles.centerTextWrap}>
            <Text style={[theme.typography.h3, { color: theme.colors.textMuted }]}>—</Text>
            <Text style={theme.typography.caption}>No limit</Text>
          </View>
        </View>
        <View style={styles.metaCol}>
          <Text style={theme.typography.bodyMedium}>No overall monthly budget set</Text>
          <Text style={theme.typography.caption}>
            Add an Overall budget in Plan to track total monthly spending against a target.
          </Text>
          {onSetupPress ? (
            <Pressable onPress={onSetupPress} style={{ marginTop: 6 }}>
              <Text
                style={[
                  theme.typography.caption,
                  { color: theme.colors.primary, fontWeight: '700' },
                ]}
              >
                Set Overall Budget →
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [circumference, 0],
  });

  const ringColor =
    budgetStatus.status === 'over_budget'
      ? theme.colors.negativeAccent
      : budgetStatus.status === 'attention'
        ? theme.colors.attentionAccent
        : theme.colors.primary;

  const pctRounded = Math.round(budgetStatus.utilizationPct);

  return (
    <View style={styles.rowWrap}>
      <View style={[styles.ringContainer, { width: size, height: size }]}>
        <Svg width={size} height={size}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={theme.colors.trackBg}
            strokeWidth={strokeWidth}
            fill="none"
          />
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={ringColor}
            strokeWidth={strokeWidth}
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            fill="none"
            rotation="-90"
            origin={`${size / 2}, ${size / 2}`}
          />
        </Svg>
        <View style={styles.centerTextWrap}>
          <Text style={[theme.typography.h2, theme.typography.numeric]}>
            {pctRounded}%
          </Text>
          <Text style={theme.typography.caption}>Used</Text>
        </View>
      </View>

      <View style={styles.metaCol}>
        <View style={styles.metaTop}>
          <Text style={theme.typography.label}>MONTHLY BUDGET</Text>
          <ProvenanceBadge provenance="calculated" />
        </View>
        <Text style={[theme.typography.h2, theme.typography.numeric]}>
          {formatMoney(budgetStatus.budget.monthlyLimit, currency, locale)}
        </Text>
        <Text style={[theme.typography.caption, theme.typography.numeric]}>
          Spent {formatMoney(budgetStatus.spent, currency, locale)}
        </Text>
        <Text
          style={[
            theme.typography.caption,
            theme.typography.numeric,
            {
              color:
                budgetStatus.remaining < 0
                  ? theme.colors.negativeText
                  : theme.colors.positiveText,
              fontWeight: '600',
            },
          ]}
        >
          {budgetStatus.remaining >= 0
            ? `${formatMoney(budgetStatus.remaining, currency, locale)} remaining`
            : `${formatMoney(Math.abs(budgetStatus.remaining), currency, locale)} over budget`}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  emptyWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  ringContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerTextWrap: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaCol: {
    flex: 1,
    gap: 4,
  },
  metaTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
