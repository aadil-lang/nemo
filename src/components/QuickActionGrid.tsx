import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { triggerCalmHaptic } from './DesignPrimitives';

export type QuickActionKey = 'expense' | 'income' | 'transfer' | 'ask_nemo';

export interface QuickActionItem {
  key: QuickActionKey;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone: 'coral' | 'mint' | 'neutral' | 'teal';
}

export const QUICK_ACTIONS: QuickActionItem[] = [
  { key: 'expense', label: 'Expense', icon: 'remove-circle-outline', tone: 'coral' },
  { key: 'income', label: 'Income', icon: 'add-circle-outline', tone: 'mint' },
  { key: 'transfer', label: 'Transfer', icon: 'swap-horizontal-outline', tone: 'neutral' },
  { key: 'ask_nemo', label: 'Ask Nemo', icon: 'sparkles-outline', tone: 'teal' },
];

export function QuickActionGrid({
  onSelectAction,
}: {
  onSelectAction: (key: QuickActionKey) => void;
}) {
  const { theme } = useTheme();

  const bgMap = {
    coral: theme.colors.iconBadgeCoral,
    mint: theme.colors.iconBadgeMint,
    neutral: theme.colors.iconBadgeNeutral,
    teal: theme.colors.iconBadgeTeal,
  };

  const fgMap = {
    coral: theme.colors.negativeText,
    mint: theme.colors.positiveText,
    neutral: theme.colors.textPrimary,
    teal: theme.colors.primary,
  };

  return (
    <View style={styles.row} accessibilityRole="toolbar" accessibilityLabel="Quick actions">
      {QUICK_ACTIONS.map((item) => (
        <Pressable
          key={item.key}
          onPress={() => {
            triggerCalmHaptic('light');
            onSelectAction(item.key);
          }}
          accessibilityRole="button"
          accessibilityLabel={item.label}
          style={({ pressed }) => [
            styles.tile,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.card,
              opacity: pressed ? 0.85 : 1,
            },
            theme.shadows.card,
          ]}
        >
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: bgMap[item.tone], borderColor: theme.colors.border },
            ]}
          >
            <Ionicons name={item.icon} size={20} color={fgMap[item.tone]} />
          </View>
          <Text
            numberOfLines={1}
            style={[
              theme.typography.caption,
              { fontWeight: '600', color: theme.colors.textPrimary },
            ]}
          >
            {item.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  tile: {
    flex: 1,
    minHeight: 78,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
