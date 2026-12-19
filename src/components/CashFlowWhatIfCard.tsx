import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Line, Polyline } from 'react-native-svg';
import {
  computeActualVerifiedBalance,
  parseCurrencyInput,
  simulateMonthlyCashFlow,
} from '../services/finance/financeEngine';
import { formatMoney } from '../services/globalisation/locale';
import { useTheme } from '../theme/ThemeContext';
import { BankAccount, CurrencyCode } from '../types/domain';
import { Card } from './DesignPrimitives';

const DURATION_OPTIONS = [3, 6, 12, 24] as const;

export function CashFlowWhatIfCard({
  accounts,
  currency,
  locale,
  onAskNemo,
  onClose,
}: {
  accounts: BankAccount[];
  currency: CurrencyCode;
  locale: string;
  onAskNemo: (prompt: string) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const verifiedOpening = computeActualVerifiedBalance(accounts, currency);

  const [months, setMonths] = useState<number>(6);
  const [openingInput, setOpeningInput] = useState(
    verifiedOpening !== null ? String(verifiedOpening) : '',
  );
  const [incomeInput, setIncomeInput] = useState('');
  const [expenseInput, setExpenseInput] = useState('');
  const [savingsInput, setSavingsInput] = useState('0');
  const [oneTimeAmountInput, setOneTimeAmountInput] = useState('');
  const [oneTimeMonthInput, setOneTimeMonthInput] = useState('2');
  const [overrideIncomeInput, setOverrideIncomeInput] = useState('');
  const [overrideMonthsInput, setOverrideMonthsInput] = useState('1');

  const openingCash =
    openingInput.trim() === '' ? null : parseCurrencyInput(openingInput);
  const monthlyIncome =
    incomeInput.trim() === '' ? null : parseCurrencyInput(incomeInput);
  const monthlyExpenses =
    expenseInput.trim() === '' ? null : parseCurrencyInput(expenseInput);
  const monthlySavings =
    savingsInput.trim() === '' ? 0 : (parseCurrencyInput(savingsInput) ?? -1);

  const oneTimeAmount =
    oneTimeAmountInput.trim() === '' ? null : parseCurrencyInput(oneTimeAmountInput);
  const oneTimeMonth = Number(oneTimeMonthInput.trim());

  const overrideAmount =
    overrideIncomeInput.trim() === '' ? null : parseCurrencyInput(overrideIncomeInput);
  const overrideMonths = Number(overrideMonthsInput.trim());

  const baselineSim = useMemo(
    () =>
      simulateMonthlyCashFlow({
        openingCash,
        monthlyIncome,
        monthlyExpenses,
        monthlySavings,
        months,
        currency,
      }),
    [openingCash, monthlyIncome, monthlyExpenses, monthlySavings, months, currency],
  );

  const scenarioSim = useMemo(
    () =>
      simulateMonthlyCashFlow({
        openingCash,
        monthlyIncome,
        monthlyExpenses,
        monthlySavings,
        months,
        currency,
        oneTimeExpense:
          oneTimeAmount !== null && Number.isInteger(oneTimeMonth)
            ? { month: oneTimeMonth, amount: oneTimeAmount }
            : null,
        incomeOverride:
          overrideAmount !== null && Number.isInteger(overrideMonths)
            ? { amount: overrideAmount, durationMonths: overrideMonths }
            : null,
      }),
    [
      openingCash,
      monthlyIncome,
      monthlyExpenses,
      monthlySavings,
      months,
      currency,
      oneTimeAmount,
      oneTimeMonth,
      overrideAmount,
      overrideMonths,
    ],
  );

  const handleReset = () => {
    setOpeningInput(verifiedOpening !== null ? String(verifiedOpening) : '');
    setIncomeInput('');
    setExpenseInput('');
    setSavingsInput('0');
    setOneTimeAmountInput('');
    setOneTimeMonthInput('2');
    setOverrideIncomeInput('');
    setOverrideMonthsInput('1');
  };

  const chartWidth = 280;
  const chartHeight = 96;
  const chartData = useMemo(() => {
    if (baselineSim.status !== 'projected' || scenarioSim.status !== 'projected') {
      return null;
    }
    const allCash = [
      ...baselineSim.months.map((r) => r.closingCash),
      ...scenarioSim.months.map((r) => r.closingCash),
      0,
    ];
    const min = Math.min(...allCash);
    const max = Math.max(...allCash);
    const span = Math.max(max - min, 1);
    const toPoints = (rows: typeof scenarioSim.months) =>
      rows
        .map((r, idx) => {
          const x =
            rows.length === 1
              ? chartWidth / 2
              : (idx / (rows.length - 1)) * (chartWidth - 16) + 8;
          const y = chartHeight - 10 - ((r.closingCash - min) / span) * (chartHeight - 20);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
    const zeroY = chartHeight - 10 - ((0 - min) / span) * (chartHeight - 20);
    return {
      baselinePoints: toPoints(baselineSim.months),
      scenarioPoints: toPoints(scenarioSim.months),
      zeroY,
    };
  }, [baselineSim, scenarioSim]);

  return (
    <Card tone="elevated" style={styles.card}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={theme.typography.h3}>Cash Flow What If?</Text>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
            {verifiedOpening !== null
              ? `Verified opening balance: ${formatMoney(verifiedOpening, currency, locale)}`
              : 'Opening balance unavailable — enter a starting amount below.'}
          </Text>
        </View>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close Cash Flow simulator">
          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
            Close
          </Text>
        </Pressable>
      </View>

      <View style={styles.durationRow}>
        {DURATION_OPTIONS.map((opt) => {
          const active = months === opt;
          return (
            <Pressable
              key={opt}
              onPress={() => setMonths(opt)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Project ${opt} months`}
              style={[
                styles.durationPill,
                {
                  borderColor: active ? theme.colors.primary : theme.colors.border,
                  backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                },
              ]}
            >
              <Text
                style={[
                  theme.typography.caption,
                  { color: active ? theme.colors.primary : theme.colors.textSecondary, fontWeight: '600' },
                ]}
              >
                {opt} mo
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.gridRow}>
        <View style={styles.field}>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
            Opening cash
          </Text>
          <TextInput
            value={openingInput}
            onChangeText={setOpeningInput}
            keyboardType="numeric"
            placeholder="Required"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
            ]}
          />
        </View>
        <View style={styles.field}>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
            Monthly income
          </Text>
          <TextInput
            value={incomeInput}
            onChangeText={setIncomeInput}
            keyboardType="numeric"
            placeholder="Required"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
            ]}
          />
        </View>
      </View>

      <View style={styles.gridRow}>
        <View style={styles.field}>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
            Monthly expenses
          </Text>
          <TextInput
            value={expenseInput}
            onChangeText={setExpenseInput}
            keyboardType="numeric"
            placeholder="Required"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
            ]}
          />
        </View>
        <View style={styles.field}>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
            Monthly savings
          </Text>
          <TextInput
            value={savingsInput}
            onChangeText={setSavingsInput}
            keyboardType="numeric"
            placeholder="0"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
            ]}
          />
        </View>
      </View>

      <View style={styles.gridRow}>
        <View style={styles.field}>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
            One-time expense
          </Text>
          <TextInput
            value={oneTimeAmountInput}
            onChangeText={setOneTimeAmountInput}
            keyboardType="numeric"
            placeholder="Optional"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
            ]}
          />
        </View>
        <View style={styles.field}>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
            In month (1–{months})
          </Text>
          <TextInput
            value={oneTimeMonthInput}
            onChangeText={setOneTimeMonthInput}
            keyboardType="numeric"
            placeholder="2"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
            ]}
          />
        </View>
      </View>

      <View style={styles.gridRow}>
        <View style={styles.field}>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
            Income override
          </Text>
          <TextInput
            value={overrideIncomeInput}
            onChangeText={setOverrideIncomeInput}
            keyboardType="numeric"
            placeholder="Optional (e.g. 0)"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
            ]}
          />
        </View>
        <View style={styles.field}>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
            For duration (mo)
          </Text>
          <TextInput
            value={overrideMonthsInput}
            onChangeText={setOverrideMonthsInput}
            keyboardType="numeric"
            placeholder="1"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
            ]}
          />
        </View>
      </View>

      {scenarioSim.status === 'insufficient_baseline' ? (
        <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
          Enter opening cash, monthly income, and monthly expenses to run the deterministic projection. Missing values are never substituted with zero.
        </Text>
      ) : scenarioSim.status !== 'projected' ? (
        <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>
          Please enter valid non-negative numbers within the selected {months}-month window.
        </Text>
      ) : (
        <View style={{ gap: 8 }}>
          {scenarioSim.hasProjectedShortfall ? (
            <Text style={[theme.typography.caption, { color: theme.colors.negativeText, fontWeight: '700' }]}>
              Projected shortfall first occurs in month {scenarioSim.firstShortfallMonth} (scenario only, not an actual overdraft).
            </Text>
          ) : null}

          {chartData ? (
            <Svg
              width="100%"
              height={chartHeight}
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              accessibilityLabel={`Cash flow projection chart over ${months} months. Final baseline: ${formatMoney(baselineSim.months[baselineSim.months.length - 1].closingCash, currency, locale)}. Final scenario: ${formatMoney(scenarioSim.months[scenarioSim.months.length - 1].closingCash, currency, locale)}.`}
            >
              <Line
                x1={8}
                y1={chartData.zeroY}
                x2={chartWidth - 8}
                y2={chartData.zeroY}
                stroke={theme.colors.borderStrong}
                strokeWidth={1}
                strokeDasharray="4 4"
              />
              <Polyline
                points={chartData.baselinePoints}
                fill="none"
                stroke={theme.colors.textMuted}
                strokeWidth={2}
              />
              <Polyline
                points={chartData.scenarioPoints}
                fill="none"
                stroke={scenarioSim.hasProjectedShortfall ? theme.colors.negativeAccent : theme.colors.primary}
                strokeWidth={2.5}
              />
            </Svg>
          ) : null}

          <View style={styles.breakdown}>
            {scenarioSim.months
              .filter(
                (row, idx, arr) =>
                  arr.length <= 12 ||
                  idx < 6 ||
                  row.month === scenarioSim.firstShortfallMonth ||
                  idx === arr.length - 1,
              )
              .map((row) => (
                <View key={row.month} style={styles.breakdownRow}>
                <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
                  Month {row.month}
                </Text>
                <Text
                  style={[
                    theme.typography.caption,
                    theme.typography.numeric,
                    { color: row.isShortfall ? theme.colors.negativeText : theme.colors.textPrimary },
                  ]}
                >
                  {formatMoney(row.closingCash, currency, locale)}
                  {row.isShortfall ? ' (shortfall)' : ''}
                </Text>
              </View>
              ))}
          </View>
        </View>
      )}

      <Text style={[theme.typography.caption, { color: theme.colors.textMuted }]}>
        {scenarioSim.disclosure}
      </Text>

      <View style={styles.actionsRow}>
        <Pressable onPress={handleReset} accessibilityRole="button" accessibilityLabel="Reset Cash Flow simulation">
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary, fontWeight: '600' }]}>
            Reset
          </Text>
        </Pressable>
        {scenarioSim.status === 'projected' ? (
          <Pressable
            onPress={() => {
              const last = scenarioSim.months[scenarioSim.months.length - 1];
              const baseLast = baselineSim.months[baselineSim.months.length - 1];
              onAskNemo(
                `Help me understand this ${months}-month cash-flow scenario: baseline ends at ${formatMoney(baseLast.closingCash, currency, locale)}, scenario ends at ${formatMoney(last.closingCash, currency, locale)}${scenarioSim.hasProjectedShortfall ? ` with a projected shortfall in month ${scenarioSim.firstShortfallMonth}` : ''}. (${scenarioSim.disclosure})`,
              );
            }}
            accessibilityRole="button"
            accessibilityLabel="Ask Nemo about Cash Flow scenario"
          >
            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
              Ask Nemo
            </Text>
          </Pressable>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  durationRow: { flexDirection: 'row', gap: 8 },
  durationPill: { flex: 1, borderWidth: 1, borderRadius: 12, paddingVertical: 8, alignItems: 'center' },
  gridRow: { flexDirection: 'row', gap: 8 },
  field: { flex: 1, gap: 4 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  breakdown: { gap: 4, marginTop: 4 },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between' },
  actionsRow: { flexDirection: 'row', gap: 16, marginTop: 2 },
});
