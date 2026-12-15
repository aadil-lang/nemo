import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  AnimatedNumber,
  Card,
  PrimaryButton,
  ProvenanceBadge,
  StateBanner,
} from '../components/DesignPrimitives';
import { NemoCharacter } from '../components/NemoCharacter';
import { formatLocalDate, formatMoney } from '../services/globalisation/locale';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';

export function HomeScreen({
  onOpenQuickActions,
}: {
  onOpenQuickActions: () => void;
}) {
  const { theme } = useTheme();
  const {
    workspace,
    availableToSpend,
    budgetStatuses,
    insights,
    currentPeriodLabel,
    setActiveTab,
    reopenOnboarding,
    globalNemoState,
  } = useNemoStore();

  const [showFormula, setShowFormula] = useState(false);

  if (!workspace || !availableToSpend) {
    return (
      <View style={[styles.container, { backgroundColor: theme.colors.background, padding: 20 }]}>
        <StateBanner
          kind="loading"
          title="Preparing your calm overview"
          message="Loading your personal finance workspace..."
        />
      </View>
    );
  }

  const { profile, transactions, savingsGoals, accounts } = workspace;
  const currency = profile.currency;
  const locale = profile.locale;

  const totalGoalSaved = savingsGoals.reduce((sum, g) => sum + g.currentAmount, 0);
  const recentTxs = transactions.slice(0, 5);
  const hasOverBudget = budgetStatuses.some((b) => b.status === 'over_budget');

  const contextualNemoState =
    hasOverBudget || availableToSpend.availableToSpend < 0
      ? 'concerned'
      : globalNemoState;

  const contextualMessage =
    availableToSpend.sufficiencyStatus === 'insufficient'
      ? `Hi ${profile.preferredName}! Add an income source or bank balance in Plan so I can calculate your Available-to-Spend.`
      : hasOverBudget
        ? `One or more budgets crossed their limit for ${currentPeriodLabel}. Want to review adjustments together?`
        : `Looking calm for ${currentPeriodLabel}, ${profile.preferredName}. Ask me anytime before making a bigger purchase.`;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={styles.content}
    >
      {/* Header */}
      <View style={styles.headerRow}>
        <View>
          <Text style={theme.typography.caption}>{currentPeriodLabel}</Text>
          <Text style={theme.typography.h1}>
            Hello, {profile.preferredName || 'Friend'}
          </Text>
        </View>
        <PrimaryButton
          title="+ Quick Action"
          onPress={onOpenQuickActions}
          variant="secondary"
          style={styles.quickBtn}
        />
      </View>

      {/* Incomplete Onboarding Banner */}
      {workspace.onboarding.allowDashboardWithIncomplete &&
      workspace.onboarding.skippedSteps.length > 0 ? (
        <StateBanner
          kind="attention"
          title="Setup partially completed"
          message="Some onboarding steps were skipped. Complete them anytime to refine your estimates."
          actionLabel="Resume Setup"
          onAction={reopenOnboarding}
        />
      ) : null}

      {/* Compact Nemo Presence */}
      <Pressable onPress={() => setActiveTab('Nemo')}>
        <NemoCharacter
          state={contextualNemoState}
          presentation="compact"
          message={contextualMessage}
        />
      </Pressable>

      {/* Hero Available-to-Spend Card */}
      <Card tone={availableToSpend.availableToSpend < 0 ? 'coral' : 'default'}>
        <View style={styles.cardTopRow}>
          <Text style={theme.typography.label}>AVAILABLE TO SPEND</Text>
          <ProvenanceBadge provenance={availableToSpend.provenance} />
        </View>

        <AnimatedNumber
          value={availableToSpend.availableToSpend}
          formatter={(n) => formatMoney(n, currency, locale)}
          style={[
            theme.typography.heroNum,
            {
              marginTop: 6,
              color:
                availableToSpend.availableToSpend < 0
                  ? theme.colors.negativeText
                  : theme.colors.textPrimary,
            },
          ]}
        />

        <Text style={[theme.typography.caption, { marginTop: 6 }]}>
          {availableToSpend.sufficiencyStatus === 'insufficient'
            ? `Missing data: ${availableToSpend.missingInputs.join(', ')}.`
            : availableToSpend.sufficiencyStatus === 'partial'
              ? `Estimated with partial inputs (${availableToSpend.missingInputs.join(', ')} missing).`
              : 'Calculated deterministically from your income, expenses, open budgets, savings & debt.'}
        </Text>

        <Pressable onPress={() => setShowFormula((v) => !v)} style={{ marginTop: 10 }}>
          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
            {showFormula ? 'Hide formula breakdown ↑' : 'How Nemo calculates this ↓'}
          </Text>
        </Pressable>

        {showFormula ? (
          <View style={[styles.formulaBox, { borderTopColor: theme.colors.border }]}>
            <Text style={theme.typography.caption}>{availableToSpend.formulaDescription}</Text>
            <View style={styles.formulaLine}>
              <Text style={theme.typography.caption}>Effective monthly income</Text>
              <Text style={theme.typography.numeric}>
                {formatMoney(
                  Math.max(
                    availableToSpend.expectedMonthlyIncome,
                    availableToSpend.recordedMonthlyIncome,
                  ),
                  currency,
                  locale,
                )}
              </Text>
            </View>
            <View style={styles.formulaLine}>
              <Text style={theme.typography.caption}>Recorded expenses</Text>
              <Text style={theme.typography.numeric}>
                −{formatMoney(availableToSpend.recordedMonthlyExpenses, currency, locale)}
              </Text>
            </View>
            <View style={styles.formulaLine}>
              <Text style={theme.typography.caption}>Remaining category budgets</Text>
              <Text style={theme.typography.numeric}>
                −{formatMoney(availableToSpend.plannedCategoryBudgetsRemaining, currency, locale)}
              </Text>
            </View>
            <View style={styles.formulaLine}>
              <Text style={theme.typography.caption}>Savings target & debt obligations</Text>
              <Text style={theme.typography.numeric}>
                −
                {formatMoney(
                  availableToSpend.monthlySavingsCommitment + availableToSpend.monthlyDebtObligation,
                  currency,
                  locale,
                )}
              </Text>
            </View>
          </View>
        ) : null}
      </Card>

      {/* Actual Bank Balance vs Monthly Cashflow */}
      <Card tone="elevated">
        <View style={styles.cardTopRow}>
          <Text style={theme.typography.label}>ACTUAL ACCOUNT BALANCES</Text>
          <ProvenanceBadge
            provenance={
              accounts[0]?.provenance ?? 'user_entered'
            }
          />
        </View>
        <Text style={[theme.typography.h2, theme.typography.numeric, { marginTop: 4 }]}>
          {availableToSpend.actualVerifiedBalance !== null
            ? formatMoney(availableToSpend.actualVerifiedBalance, currency, locale)
            : 'No account balance added yet'}
        </Text>
        <Text style={[theme.typography.caption, { marginTop: 2 }]}>
          Actual bank balances are kept distinct from monthly calculated Available-to-Spend.
        </Text>
      </Card>

      {/* Income, Expenses, Savings Trio */}
      <View style={styles.trioRow}>
        <Card style={styles.trioCard}>
          <Text style={theme.typography.caption}>Monthly Income</Text>
          <Text
            style={[
              theme.typography.h3,
              theme.typography.numeric,
              { color: theme.colors.positiveText, marginTop: 4 },
            ]}
          >
            {formatMoney(
              Math.max(
                availableToSpend.expectedMonthlyIncome,
                availableToSpend.recordedMonthlyIncome,
              ),
              currency,
              locale,
              { compact: true },
            )}
          </Text>
        </Card>
        <Card style={styles.trioCard}>
          <Text style={theme.typography.caption}>Expenses</Text>
          <Text
            style={[
              theme.typography.h3,
              theme.typography.numeric,
              { color: theme.colors.negativeText, marginTop: 4 },
            ]}
          >
            {formatMoney(availableToSpend.recordedMonthlyExpenses, currency, locale, {
              compact: true,
            })}
          </Text>
        </Card>
        <Card style={styles.trioCard}>
          <Text style={theme.typography.caption}>Goal Savings</Text>
          <Text
            style={[
              theme.typography.h3,
              theme.typography.numeric,
              { color: theme.colors.primary, marginTop: 4 },
            ]}
          >
            {formatMoney(totalGoalSaved, currency, locale, { compact: true })}
          </Text>
        </Card>
      </View>

      {/* Budget Progress */}
      <Card>
        <View style={styles.sectionHeader}>
          <Text style={theme.typography.h3}>Budget Progress</Text>
          <Pressable onPress={() => setActiveTab('Plan')}>
            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
              Manage →
            </Text>
          </Pressable>
        </View>
        {budgetStatuses.length === 0 ? (
          <Text style={[theme.typography.caption, { marginTop: 8 }]}>
            No budgets set yet. Create monthly or category limits in Plan.
          </Text>
        ) : (
          <View style={styles.listStack}>
            {budgetStatuses.slice(0, 4).map((item) => {
              const barColor =
                item.status === 'over_budget'
                  ? theme.colors.negativeAccent
                  : item.status === 'attention'
                    ? theme.colors.attentionAccent
                    : theme.colors.primary;
              return (
                <View key={item.budget.id} style={styles.budgetRow}>
                  <View style={styles.budgetTop}>
                    <Text style={theme.typography.bodyMedium}>{item.budget.category}</Text>
                    <Text style={[theme.typography.caption, theme.typography.numeric]}>
                      {formatMoney(item.spent, currency, locale)} /{' '}
                      {formatMoney(item.budget.monthlyLimit, currency, locale)}
                    </Text>
                  </View>
                  <View style={[styles.barTrack, { backgroundColor: theme.colors.surfaceElevated }]}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          width: `${Math.min(100, item.utilizationPct)}%`,
                          backgroundColor: barColor,
                        },
                      ]}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </Card>

      {/* Personalized Insights */}
      {insights.length > 0 ? (
        <View style={styles.listStack}>
          <Text style={theme.typography.h3}>Personalised Insights</Text>
          {insights.map((ins) => (
            <Card
              key={ins.id}
              tone={
                ins.tone === 'positive'
                  ? 'mint'
                  : ins.tone === 'attention'
                    ? 'amber'
                    : ins.tone === 'negative'
                      ? 'coral'
                      : 'default'
              }
            >
              <View style={styles.cardTopRow}>
                <Text style={theme.typography.bodyMedium}>{ins.title}</Text>
                <ProvenanceBadge provenance={ins.provenance} />
              </View>
              <Text style={[theme.typography.caption, { marginTop: 4 }]}>{ins.body}</Text>
              {ins.actionLabel && ins.actionTarget ? (
                <Pressable
                  onPress={() => setActiveTab(ins.actionTarget!)}
                  style={{ marginTop: 8 }}
                >
                  <Text
                    style={[
                      theme.typography.caption,
                      { color: theme.colors.primary, fontWeight: '700' },
                    ]}
                  >
                    {ins.actionLabel} →
                  </Text>
                </Pressable>
              ) : null}
            </Card>
          ))}
        </View>
      ) : null}

      {/* Recent Transactions */}
      <Card>
        <View style={styles.sectionHeader}>
          <Text style={theme.typography.h3}>Recent Transactions</Text>
          <Pressable onPress={() => setActiveTab('Activity')}>
            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
              View all →
            </Text>
          </Pressable>
        </View>
        {recentTxs.length === 0 ? (
          <Text style={[theme.typography.caption, { marginTop: 8 }]}>
            No transactions recorded yet. Add one via Quick Actions or import a PDF statement in Activity.
          </Text>
        ) : (
          <View style={styles.listStack}>
            {recentTxs.map((tx) => (
              <View
                key={tx.id}
                style={[styles.txRow, { borderBottomColor: theme.colors.border }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={theme.typography.bodyMedium}>{tx.description}</Text>
                  <Text style={theme.typography.caption}>
                    {tx.category} · {formatLocalDate(tx.occurredAt, locale)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 3 }}>
                  <Text
                    style={[
                      theme.typography.bodyMedium,
                      theme.typography.numeric,
                      {
                        color:
                          tx.kind === 'income'
                            ? theme.colors.positiveText
                            : theme.colors.textPrimary,
                      },
                    ]}
                  >
                    {formatMoney(
                      tx.kind === 'income' ? tx.amount : -tx.amount,
                      currency,
                      locale,
                      { showSign: true },
                    )}
                  </Text>
                  <ProvenanceBadge provenance={tx.provenance} />
                </View>
              </View>
            ))}
          </View>
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 16,
    paddingBottom: 100,
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  quickBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  formulaBox: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 6,
  },
  formulaLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  trioRow: {
    flexDirection: 'row',
    gap: 10,
  },
  trioCard: {
    flex: 1,
    padding: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  listStack: {
    marginTop: 10,
    gap: 10,
  },
  budgetRow: {
    gap: 5,
  },
  budgetTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  barTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 999,
  },
  txRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
});
