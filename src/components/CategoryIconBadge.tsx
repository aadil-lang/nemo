import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { TransactionKind, TransactionNature } from '../types/domain';

type BadgeTone = 'teal' | 'mint' | 'amber' | 'coral' | 'neutral';

interface CategoryVisual {
  icon: keyof typeof Ionicons.glyphMap;
  tone: BadgeTone;
}

const CATEGORY_PATTERNS: Array<{ match: RegExp; visual: CategoryVisual }> = [
  { match: /rent|housing|mortgage/i, visual: { icon: 'home-outline', tone: 'teal' } },
  { match: /grocer|kirana|supermarket/i, visual: { icon: 'cart-outline', tone: 'mint' } },
  { match: /dining|chai|food|coffee|pub|hawker|restaurant/i, visual: { icon: 'restaurant-outline', tone: 'amber' } },
  { match: /transport|metro|rail|transit|mrt|salik|auto|fuel/i, visual: { icon: 'car-outline', tone: 'teal' } },
  { match: /utilit|recharge|dewa|energy|telco|internet|bill/i, visual: { icon: 'flash-outline', tone: 'amber' } },
  { match: /emi|loan|debt|credit/i, visual: { icon: 'card-outline', tone: 'coral' } },
  { match: /health|pharmacy|medical/i, visual: { icon: 'medkit-outline', tone: 'coral' } },
  { match: /shopping|retail/i, visual: { icon: 'bag-handle-outline', tone: 'teal' } },
  { match: /subscri/i, visual: { icon: 'repeat-outline', tone: 'neutral' } },
  { match: /salary|payroll|wage|business|freelance|consulting|dividend|interest/i, visual: { icon: 'wallet-outline', tone: 'mint' } },
  { match: /saving|goal|emergency/i, visual: { icon: 'shield-checkmark-outline', tone: 'mint' } },
  { match: /transfer|upi|paynow/i, visual: { icon: 'swap-horizontal-outline', tone: 'neutral' } },
];

export function resolveCategoryVisual(
  category: string,
  kind?: TransactionKind,
  nature?: TransactionNature,
): CategoryVisual {
  if (nature === 'refund') return { icon: 'return-down-back-outline', tone: 'mint' };
  if (nature === 'internal_transfer') return { icon: 'swap-horizontal-outline', tone: 'neutral' };
  if (nature === 'credit_card_repayment') return { icon: 'card-outline', tone: 'teal' };
  if (nature === 'savings_contribution') return { icon: 'shield-checkmark-outline', tone: 'mint' };

  for (const entry of CATEGORY_PATTERNS) {
    if (entry.match.test(category)) return entry.visual;
  }
  return kind === 'income'
    ? { icon: 'arrow-down-circle-outline', tone: 'mint' }
    : { icon: 'pricetag-outline', tone: 'neutral' };
}

export function CategoryIconBadge({
  category,
  kind,
  nature,
  style,
}: {
  category: string;
  kind?: TransactionKind;
  nature?: TransactionNature;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const { icon, tone } = resolveCategoryVisual(category, kind, nature);

  const bgMap: Record<BadgeTone, string> = {
    teal: theme.colors.iconBadgeTeal,
    mint: theme.colors.iconBadgeMint,
    amber: theme.colors.iconBadgeAmber,
    coral: theme.colors.iconBadgeCoral,
    neutral: theme.colors.iconBadgeNeutral,
  };

  const fgMap: Record<BadgeTone, string> = {
    teal: theme.colors.primary,
    mint: theme.colors.positiveText,
    amber: theme.colors.attentionText,
    coral: theme.colors.negativeText,
    neutral: theme.colors.textSecondary,
  };

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: bgMap[tone],
          borderColor: theme.colors.border,
        },
        style,
      ]}
      accessible={false}
    >
      <Ionicons name={icon} size={18} color={fgMap[tone]} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
