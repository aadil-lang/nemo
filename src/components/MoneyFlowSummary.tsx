import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ActivityFilterKey } from '../services/finance/activityHelpers';
import {
  computeMonthlyIncomeMetrics,
  computePeriodExpenseMetricsMinor,
} from '../services/finance/financeEngine';
import { toMinorUnits } from '../services/finance/money';
import { formatMoney } from '../services/globalisation/locale';
import { useTheme } from '../theme/ThemeContext';
import { CurrencyCode, IncomeSource, Transaction } from '../types/domain';
import { AnimatedProgressBar, Card } from './DesignPrimitives';

type FlowSegmentKey = 'income' | 'spending' | 'savings';

export const MONEY_FLOW_SEGMENT_TO_FILTER: Record<FlowSegmentKey, ActivityFilterKey> = {
  income: 'income',
  spending: 'expenses',
  savings: 'savings',
};

export function MoneyFlowSummary({
  transactions,
  incomeSources,
  periodStartIso,
  periodEndIso,
  currency,
  locale,
  periodLabel,
  onDrillDownActivity,
}: {
  transactions: Transaction[];
  incomeSources: IncomeSource[];
  periodStartIso: string;
  periodEndIso: string;
  currency: CurrencyCode;
  locale: string;
  periodLabel?: string;
  onDrillDownActivity: (filter: ActivityFilterKey) => void;
}) {
  const { theme } = useTheme();
  const [selected, setSelected] = useState<FlowSegmentKey>('spending');

  const incomeMetrics = computeMonthlyIncomeMetrics(
    incomeSources,
    transactions,
    periodStartIso,
    periodEndIso,
  );
  const expenseMetrics = computePeriodExpenseMetricsMinor(
    transactions,
    periodStartIso,
    periodEndIso,
  );

  const recordedIncomeMinor = toMinorUnits(incomeMetrics.recordedMonthlyIncome, currency);
  const expectedIncomeMinor = toMinorUnits(incomeMetrics.expectedMonthlyIncome, currency);

  const hasAnyFlow =
    recordedIncomeMinor > 0 ||
    expenseMetrics.netExpensesMinor > 0 ||
    expenseMetrics.savingsContributionsMinor > 0;

  const segments: Array<{
    key: FlowSegmentKey;
    label: string;
    amountMinor: number;
    note: string;
    accentColor: string;
  }> = [
    {
      key: 'income',
      label: 'Recorded Income',
      amountMinor: recordedIncomeMinor,
      note:
        expectedIncomeMinor > recordedIncomeMinor
          ? `Expected this month: ${formatMoney(expectedIncomeMinor, currency, locale)} (not yet received)`
          : 'Verified received income in current period',
      accentColor: theme.colors.positiveText,
    },
    {
      key: 'spending',
      label: 'Net Spending',
      amountMinor: expenseMetrics.netExpensesMinor,
      note: 'Excludes internal transfers and savings contributions; net of refunds',
      accentColor: theme.colors.negativeText,
    },
    {
      key: 'savings',
      label: 'Savings Moved',
      amountMinor: expenseMetrics.savingsContributionsMinor,
      note: 'Tracked separately from ordinary spending',
      accentColor: theme.colors.primary,
    },
  ];

  const activeSegment = segments.find((s) => s.key === selected) ?? segments[1];
  const maxFlowMinor = Math.max(
    recordedIncomeMinor,
    expenseMetrics.netExpensesMinor,
    expenseMetrics.savingsContributionsMinor,
    1,
  );

  return (
    <Card>
      <View style={styles.header}>
        <View>
          <Text style={theme.typography.h3}>Money Flow</Text>
          {periodLabel ? (
            <Text style={[theme.typography.caption, { color: theme.colors.textMuted }]}>
              {periodLabel}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={() => onDrillDownActivity(MONEY_FLOW_SEGMENT_TO_FILTER[selected])}
          accessibilityRole="button"
          accessibilityLabel={`View ${activeSegment.label} in Activity`}
        >
          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
            View {activeSegment.label} →
          </Text>
        </Pressable>
      </View>

      {!hasAnyFlow ? (
        <Text style={[theme.typography.caption, { color: theme.colors.textSecondary, marginTop: 8 }]}>
          No recorded income, expenses, or savings movements in this period yet.
        </Text>
      ) : (
        <>
          <View style={styles.barsContainer}>
            {segments.map((seg) => (
              <View key={`bar-${seg.key}`} style={styles.barRow}>
                <AnimatedProgressBar
                  pct={(seg.amountMinor / maxFlowMinor) * 100}
                  color={seg.accentColor}
                  trackColor={theme.colors.border}
                  height={6}
                />
              </View>
            ))}
          </View>
          <View style={styles.segmentRow}>
            {segments.map((seg) => {
              const isSelected = seg.key === selected;
              return (
                <Pressable
                  key={seg.key}
                  onPress={() => setSelected(seg.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${seg.label}: ${formatMoney(seg.amountMinor, currency, locale)}`}
                  style={[
                    styles.segmentPill,
                    {
                      borderColor: isSelected ? theme.colors.primary : theme.colors.border,
                      backgroundColor: isSelected ? theme.colors.primaryTint : theme.colors.background,
                    },
                  ]}
                >
                  <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
                    {seg.label}
                  </Text>
                  <Text
                    style={[
                      theme.typography.bodyMedium,
                      { color: seg.accentColor, fontVariant: ['tabular-nums'], marginTop: 2 },
                    ]}
                  >
                    {formatMoney(seg.amountMinor, currency, locale)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary, marginTop: 10 }]}>
            {activeSegment.note}
          </Text>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  barsContainer: {
    marginTop: 10,
    gap: 6,
  },
  barRow: {
    width: '100%',
  },
  segmentPill: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
    minHeight: 56,
    justifyContent: 'center',
  },
});
