import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Line, Polyline } from 'react-native-svg';
import { isAgentBackendConfigured } from '../services/ai/agentClient';
import {
  buildScenarioContextPayload,
  buildScenarioConversationContext,
  ConversationalAssumptionProposal,
  deriveActiveScenarioResult,
  describeScenarioMeaningfully,
  validateScenarioProposal,
} from '../services/finance/activeScenario';
import { generateUuid } from '../utils/uuid';
import { parseCurrencyInput, simulateMonthlyCashFlow } from '../services/finance/financeEngine';
import { formatMoney } from '../services/globalisation/locale';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import { CompanionStage } from './CompanionStage';
import { Card } from './DesignPrimitives';
import { NemoCharacter } from './NemoCharacter';

export function SimulationWorkspaceModal() {
  const { theme } = useTheme();
  const {
    workspace,
    session,
    activeScenario,
    closeSimulationWorkspace,
    updateScenarioAssumptions,
    openNemoWithPrompt,
    sendNemoPrompt,
  } = useNemoStore();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [assistantInput, setAssistantInput] = useState('');
  const [sending, setSending] = useState(false);
  const [proposal, setProposal] = useState<ConversationalAssumptionProposal | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const visible = Boolean(activeScenario?.isOpen);
  const currency = activeScenario?.assumptions.currency ?? workspace?.profile.currency ?? 'INR';
  const locale = workspace?.profile.locale ?? 'en-IN';

  const result = useMemo(
    () => (activeScenario ? deriveActiveScenarioResult(activeScenario) : null),
    [activeScenario],
  );

  const baselineResult = useMemo(() => {
    if (!activeScenario) return null;
    return simulateMonthlyCashFlow({
      openingCash: activeScenario.assumptions.openingCash,
      monthlyIncome: activeScenario.assumptions.monthlyIncome,
      monthlyExpenses: activeScenario.assumptions.monthlyExpenses,
      monthlySavings: activeScenario.assumptions.monthlySavings,
      months: activeScenario.assumptions.months,
      currency,
    });
  }, [activeScenario, currency]);

  if (!activeScenario || !result || !baselineResult) {
    return null;
  }

  const { assumptions } = activeScenario;

  const chartWidth = 280;
  const chartHeight = 110;
  const chartData = (() => {
    if (baselineResult.status !== 'projected' || result.status !== 'projected') {
      return null;
    }
    const allCash = [
      ...baselineResult.months.map((r) => r.closingCash),
      ...result.months.map((r) => r.closingCash),
      0,
    ];
    const min = Math.min(...allCash);
    const max = Math.max(...allCash);
    const span = Math.max(max - min, 1);
    const toPoints = (rows: typeof result.months) =>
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
    return {
      baselinePoints: toPoints(baselineResult.months),
      scenarioPoints: toPoints(result.months),
      zeroY: chartHeight - 10 - ((0 - min) / span) * (chartHeight - 20),
    };
  })();

  const handleFieldUpdate = (
    field: 'openingCash' | 'monthlyIncome' | 'monthlyExpenses' | 'monthlySavings',
    raw: string,
  ) => {
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (field === 'monthlySavings') {
        updateScenarioAssumptions(activeScenario.version, { monthlySavings: 0 });
      } else {
        updateScenarioAssumptions(activeScenario.version, { [field]: null });
      }
      return;
    }
    const parsed = parseCurrencyInput(trimmed);
    if (parsed !== null) {
      updateScenarioAssumptions(activeScenario.version, { [field]: parsed });
    }
  };

  const handleAssistantSubmit = async () => {
    const text = assistantInput.trim();
    if (!text || sending) return;
    if (!isAgentBackendConfigured() || !session?.accessToken) {
      setProposal(null);
      setFeedback('Nemo conversation service is unavailable right now. You can still adjust assumptions directly above.');
      return;
    }

    const reqScenarioId = activeScenario.scenarioId;
    const reqVersion = activeScenario.version;
    const reqUserId = session.userId;

    setSending(true);
    setFeedback(null);
    setProposal(null);

    try {
      const response = await sendNemoPrompt(text, {
        clientMessageId: generateUuid(),
        scenarioContext: buildScenarioContextPayload(activeScenario, result),
      });

      // Discard stale or cross-scenario/cross-account responses
      if (
        !activeScenario.isOpen ||
        activeScenario.scenarioId !== reqScenarioId ||
        activeScenario.version !== reqVersion ||
        session.userId !== reqUserId
      ) {
        return;
      }

      if (!response) {
        setFeedback('Conversation service returned no remote response. Your simulation remains available.');
        return;
      }

      setAssistantInput('');
      setFeedback(response.replyText);

      if (response.scenarioProposal) {
        const validated = validateScenarioProposal(response.scenarioProposal, activeScenario);
        if (validated.ok) {
          setProposal({
            label: validated.label,
            patch: validated.patch,
            baseVersion: validated.baseVersion,
          });
        } else {
          setFeedback(`${response.replyText} (Suggested change was skipped: ${validated.reason}.)`);
        }
      }
    } catch {
      setFeedback('Could not reach Nemo right now. Your simulation and direct controls remain available.');
    } finally {
      setSending(false);
    }
  };

  const handleConfirmProposal = () => {
    if (!proposal) return;
    const outcome = updateScenarioAssumptions(proposal.baseVersion, proposal.patch);
    if (outcome.ok) {
      setProposal(null);
      setAssistantInput('');
      setFeedback('Updated simulation with your confirmed assumption.');
    } else if (outcome.reason === 'stale_version') {
      setProposal(null);
      setFeedback('The simulation changed before confirming. Please request the update again.');
    } else {
      setFeedback('That assumption is out of range or unsupported.');
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={closeSimulationWorkspace}
    >
      <KeyboardAvoidingView
        style={[styles.root, { backgroundColor: theme.colors.background }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.topBar, { borderBottomColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
          <View style={{ flex: 1 }}>
            <Text style={theme.typography.h2}>{activeScenario.title}</Text>
            <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
              v{activeScenario.version} · {assumptions.months} months · Deterministic simulation
            </Text>
          </View>
          <Pressable
            onPress={closeSimulationWorkspace}
            accessibilityRole="button"
            accessibilityLabel="Close simulation workspace and return to conversation"
            style={[styles.doneBtn, { backgroundColor: theme.colors.primaryTint }]}
          >
            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '700' }]}>
              Done
            </Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <CompanionStage
            variant="strip"
            state={result.hasProjectedShortfall ? 'concerned' : 'idle'}
            title="Nemo"
            message={describeScenarioMeaningfully(activeScenario, result)}
          />
          {result.status === 'insufficient_baseline' ? (
            <Card tone="amber">
              <Text style={theme.typography.bodyMedium}>Baseline incomplete</Text>
              <Text style={theme.typography.caption}>
                Enter opening cash, monthly income, and monthly expenses below to calculate your career-break runway. Missing values are never defaulted to zero.
              </Text>
            </Card>
          ) : result.status !== 'projected' ? (
            <Card tone="coral">
              <Text style={theme.typography.caption}>
                Invalid assumption values. Check non-negative amounts and durations (1–24 months).
              </Text>
            </Card>
          ) : (
            <Card tone="elevated" style={{ gap: 10 }}>
              {result.hasProjectedShortfall ? (
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.negativeText }]}>
                  Projected shortfall in Month {result.firstShortfallMonth} (scenario only, not an actual overdraft)
                </Text>
              ) : (
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.positiveText }]}>
                  No projected shortfall over {assumptions.months} months
                </Text>
              )}
              {chartData ? (
                <Svg
                  width="100%"
                  height={chartHeight}
                  viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                  accessibilityLabel={`Career break projection chart over ${assumptions.months} months.`}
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
                  <Polyline points={chartData.baselinePoints} fill="none" stroke={theme.colors.textMuted} strokeWidth={2} />
                  <Polyline
                    points={chartData.scenarioPoints}
                    fill="none"
                    stroke={result.hasProjectedShortfall ? theme.colors.negativeAccent : theme.colors.primary}
                    strokeWidth={2.5}
                  />
                </Svg>
              ) : null}
              <Text style={[theme.typography.caption, { color: theme.colors.textMuted }]}>
                {result.disclosure}
              </Text>
            </Card>
          )}

          <Card style={{ gap: 10 }}>
            <Text style={theme.typography.h3}>Assumptions</Text>
            <View style={styles.row}>
              <View style={styles.field}>
                <Text style={theme.typography.caption}>Opening cash</Text>
                <TextInput
                  defaultValue={assumptions.openingCash !== null ? String(assumptions.openingCash) : ''}
                  onEndEditing={(e) => handleFieldUpdate('openingCash', e.nativeEvent.text)}
                  keyboardType="numeric"
                  placeholder="Required"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.input, { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.background }]}
                />
              </View>
              <View style={styles.field}>
                <Text style={theme.typography.caption}>Monthly income</Text>
                <TextInput
                  defaultValue={assumptions.monthlyIncome !== null ? String(assumptions.monthlyIncome) : ''}
                  onEndEditing={(e) => handleFieldUpdate('monthlyIncome', e.nativeEvent.text)}
                  keyboardType="numeric"
                  placeholder="Required"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.input, { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.background }]}
                />
              </View>
            </View>
            <View style={styles.row}>
              <View style={styles.field}>
                <Text style={theme.typography.caption}>Monthly expenses</Text>
                <TextInput
                  defaultValue={assumptions.monthlyExpenses !== null ? String(assumptions.monthlyExpenses) : ''}
                  onEndEditing={(e) => handleFieldUpdate('monthlyExpenses', e.nativeEvent.text)}
                  keyboardType="numeric"
                  placeholder="Required"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.input, { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.background }]}
                />
              </View>
              <View style={styles.field}>
                <Text style={theme.typography.caption}>Monthly savings</Text>
                <TextInput
                  defaultValue={String(assumptions.monthlySavings)}
                  onEndEditing={(e) => handleFieldUpdate('monthlySavings', e.nativeEvent.text)}
                  keyboardType="numeric"
                  style={[styles.input, { borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.background }]}
                />
              </View>
            </View>
          </Card>

          {result.status === 'projected' ? (
            <Card style={{ gap: 6 }}>
              <Text style={theme.typography.h3}>Monthly Projection</Text>
              {result.months
                .filter(
                  (r, idx, arr) =>
                    arr.length <= 12 ||
                    idx < 6 ||
                    r.month === result.firstShortfallMonth ||
                    idx === arr.length - 1,
                )
                .map((row) => (
                  <View key={row.month} style={styles.breakdownRow}>
                    <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
                      Month {row.month}
                      {assumptions.incomeOverride && row.month <= assumptions.incomeOverride.durationMonths
                        ? ' (break)'
                        : ''}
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
            </Card>
          ) : null}
        </ScrollView>

        {/* Floating Nemo companion button (min 56x56 touch target) */}
        {!sheetOpen ? (
          <Pressable
            onPress={() => setSheetOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Open Nemo simulation companion"
            style={[
              styles.fab,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.primary,
              },
            ]}
          >
            <NemoCharacter
              state={result.hasProjectedShortfall ? 'concerned' : 'idle'}
              presentation="compact"
            />
          </Pressable>
        ) : (
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surface,
                borderTopColor: theme.colors.borderStrong,
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text style={theme.typography.h3}>Nemo Companion</Text>
              <Pressable onPress={() => setSheetOpen(false)} accessibilityRole="button" accessibilityLabel="Close companion panel">
                <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '700' }]}>
                  Hide
                </Text>
              </Pressable>
            </View>
            <CompanionStage
              variant="strip"
              state={result.hasProjectedShortfall ? 'concerned' : 'idle'}
              title={`v${activeScenario.version}`}
              message={describeScenarioMeaningfully(activeScenario, result)}
            />
            {proposal ? (
              <Card tone="mint" style={{ gap: 6, padding: 10 }}>
                <Text style={theme.typography.caption}>Proposed change: {proposal.label}</Text>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <Pressable onPress={handleConfirmProposal} accessibilityRole="button" accessibilityLabel="Apply proposed scenario change">
                    <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '700' }]}>
                      Apply Change
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => setProposal(null)} accessibilityRole="button" accessibilityLabel="Dismiss proposed scenario change">
                    <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
                      Dismiss
                    </Text>
                  </Pressable>
                </View>
              </Card>
            ) : null}
            {feedback ? <Text style={theme.typography.caption}>{feedback}</Text> : null}
            <View style={styles.sheetComposer}>
              <TextInput
                value={assistantInput}
                onChangeText={setAssistantInput}
                placeholder='e.g. "4 month break" or "expenses 30000"'
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.input,
                  { flex: 1, borderColor: theme.colors.borderStrong, color: theme.colors.textPrimary, backgroundColor: theme.colors.background },
                ]}
              />
              <Pressable
                onPress={() => void handleAssistantSubmit()}
                disabled={sending}
                accessibilityRole="button"
                accessibilityLabel="Ask Nemo about this simulation"
                style={[styles.sendBtn, { backgroundColor: theme.colors.primary, opacity: sending ? 0.6 : 1 }]}
              >
                <Text style={[theme.typography.caption, { color: '#FFFFFF', fontWeight: '700' }]}>
                  {sending ? '...' : 'Ask'}
                </Text>
              </Pressable>
            </View>
            <Pressable
              onPress={() => {
                const ctx = buildScenarioConversationContext(activeScenario, result);
                setSheetOpen(false);
                closeSimulationWorkspace();
                openNemoWithPrompt(ctx);
              }}
              accessibilityRole="button"
              accessibilityLabel="Continue in Nemo chat with scenario context"
            >
              <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                Continue in Nemo Chat →
              </Text>
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 48,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  doneBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  content: { padding: 16, paddingBottom: 110, gap: 12 },
  row: { flexDirection: 'row', gap: 8 },
  field: { flex: 1, gap: 4 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between' },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 24,
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  sheet: {
    borderTopWidth: 1,
    padding: 16,
    gap: 10,
  },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sheetComposer: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  sendBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 },
});
