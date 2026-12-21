import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BudgetRingChart } from '../components/BudgetRingChart';
import { CategoryIconBadge } from '../components/CategoryIconBadge';
import { MoneyFlowSummary } from '../components/MoneyFlowSummary';
import {
  AnimatedNumber,
  AnimatedProgressBar,
  Card,
  PrimaryButton,
  ProvenanceBadge,
  StateBanner,
} from '../components/DesignPrimitives';
import { CompanionStage } from '../components/CompanionStage';
import { NemoCharacter } from '../components/NemoCharacter';
import {
  buildHomeCompanionAccessibilityLabel,
  selectDashboardNemoState,
} from '../services/character/nemoCharacterMotion';
import { QuickMode } from '../components/QuickActionsModal';
import {
  computeCategorySpendingBreakdown,
  getOverallBudgetSummary,
} from '../services/finance/financeEngine';
import { HomeAction, selectHomePresentation } from '../services/finance/homePresentation';
import {
  formatLocalDate,
  formatMoney,
  getCurrentFinancialPeriod,
} from '../services/globalisation/locale';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';

export function HomeScreen({
  onOpenQuickActions,
}: {
  onOpenQuickActions: (mode?: QuickMode) => void;
}) {
  const { theme, reducedMotion } = useTheme();
  const {
    workspace,
    availableToSpend,
    budgetStatuses,
    insights,
    currentPeriodLabel,
    setActiveTab,
    openActivityWithFilter,
    reopenOnboarding,
    globalNemoState,
    workspaceSnapshotStatus,
  } = useNemoStore();

  const [showFormula, setShowFormula] = useState(false);
  const entranceAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reducedMotion) {
      entranceAnim.setValue(1);
      return;
    }
    entranceAnim.setValue(0);
    Animated.timing(entranceAnim, {
      toValue: 1,
      duration: theme.motion.normal,
      useNativeDriver: true,
    }).start();
  }, [reducedMotion, entranceAnim, theme.motion.normal]);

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

  const period = getCurrentFinancialPeriod(
    profile.financialPeriodStartDay,
    new Date(),
    locale,
  );
  const overallBudget = getOverallBudgetSummary(budgetStatuses);
  const categoryBudgets = budgetStatuses.filter(
    (b) => b.budget.category.trim().toLowerCase() !== 'overall',
  );
  const categorySpending = computeCategorySpendingBreakdown(
    transactions,
    period.startIso,
    period.endIso,
    currency,
  );

  const totalGoalSaved = savingsGoals.reduce((sum, g) => sum + g.currentAmount, 0);
  const recentTxs = transactions.slice(0, 5);
  const hasOverBudget = budgetStatuses.some((b) => b.status === 'over_budget');

  const contextualNemoState = selectDashboardNemoState({
    hasOverBudget,
    availableToSpend: availableToSpend.availableToSpend,
    globalNemoState,
  });

  const contextualMessage =
    availableToSpend.sufficiencyStatus === 'insufficient'
      ? `Hi ${profile.preferredName}! Add an income source or bank balance in Plan so I can calculate your Available-to-Spend.`
      : availableToSpend.sufficiencyStatus === 'partial'
        ? `I have a partial picture for ${currentPeriodLabel}. We can refine it before you rely on the estimate.`
      : hasOverBudget
        ? `One or more budgets crossed their limit for ${currentPeriodLabel}. Want to review adjustments together?`
        : `Looking calm for ${currentPeriodLabel}, ${profile.preferredName}. Ask me anytime before making a bigger purchase.`;
  const homePresentation = selectHomePresentation({
    availableToSpend,
    insights,
    hasTransactions: transactions.length > 0,
    hasAccounts: accounts.length > 0,
    hasIncomeSources: workspace.incomeSources.length > 0,
  });

  const handleHomeAction = (action: HomeAction) => {
    if (action.kind === 'quick') {
      onOpenQuickActions(action.quickMode);
      return;
    }
    setActiveTab(action.tab);
  };

  const entranceStyle = reducedMotion
    ? undefined
    : {
        opacity: entranceAnim,
        transform: [
          {
            translateY: entranceAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [8, 0],
            }),
          },
        ],
      };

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
      </View>

      {workspaceSnapshotStatus === 'cached_offline' ? (
        <StateBanner
          kind="attention"
          title="Offline view"
          message="This financial picture is from your last successful sync. Review it, but financial actions remain unavailable until Nemo reconnects."
        />
      ) : null}

      {/* Hero Cash vs Projected Allowance Card */}
      {(() => {
        const hasVerifiedCash = availableToSpend.actualVerifiedBalance !== null;
        const primaryValue = hasVerifiedCash
          ? availableToSpend.currentlyAvailableCash
          : availableToSpend.availableToSpend;
        const primaryProvenance = hasVerifiedCash
          ? accounts.find((a) => a.accountType !== 'credit_card')?.provenance ?? 'user_entered'
          : availableToSpend.provenance;

        return (
          <Card tone={primaryValue < 0 ? 'coral' : 'default'}>
            <View style={styles.cardTopRow}>
              <Text style={theme.typography.label}>{homePresentation.primary.label.toUpperCase()}</Text>
              <ProvenanceBadge provenance={primaryProvenance} />
            </View>

            {homePresentation.primary.kind === 'unavailable' ? (
              <Text style={[theme.typography.h2, { marginTop: 6 }]}>
                Not enough information yet
              </Text>
            ) : (
              <AnimatedNumber
                value={primaryValue}
                formatter={(n) => formatMoney(n, currency, locale)}
                style={[
                  theme.typography.heroNum,
                  {
                    marginTop: 6,
                    color:
                      primaryValue < 0
                        ? theme.colors.negativeText
                        : theme.colors.textPrimary,
                  },
                ]}
              />
            )}

            <Text style={[theme.typography.caption, { marginTop: 6 }]}>
              {homePresentation.primary.kind === 'unavailable'
                ? homePresentation.primary.explanation
                : hasVerifiedCash
                ? 'Verified cash on hand from your linked accounts — does not include unreceived expected income.'
                : availableToSpend.sufficiencyStatus === 'insufficient'
                  ? `Missing data: ${availableToSpend.missingInputs.join(', ')}. Add a verified account balance or income source.`
                  : availableToSpend.unreceivedExpectedIncome > 0
                    ? `Estimated allowance (${availableToSpend.missingInputs.join(', ')}). No verified bank balance added yet.`
                    : 'Calculated deterministically from recorded income, expenses, budgets, savings & debt.'}
            </Text>

            {hasVerifiedCash ? (
              <View
                style={{
                  marginTop: 12,
                  paddingTop: 10,
                  borderTopWidth: 1,
                  borderTopColor: theme.colors.border,
                }}
              >
                <View style={styles.cardTopRow}>
                  <Text style={theme.typography.label}>PROJECTED SPENDING ALLOWANCE</Text>
                  <ProvenanceBadge provenance={availableToSpend.provenance} />
                </View>
                <Text
                  style={[
                    theme.typography.h3,
                    theme.typography.numeric,
                    {
                      marginTop: 4,
                      color:
                        availableToSpend.availableToSpend < 0
                          ? theme.colors.negativeText
                          : theme.colors.textPrimary,
                    },
                  ]}
                >
                  {formatMoney(availableToSpend.availableToSpend, currency, locale)}
                </Text>
                <Text style={[theme.typography.caption, { marginTop: 2 }]}>
                  {availableToSpend.unreceivedExpectedIncome > 0
                    ? `Estimate including ${formatMoney(availableToSpend.unreceivedExpectedIncome, currency, locale)} in expected income not yet received.`
                    : availableToSpend.sufficiencyStatus === 'partial'
                      ? `Estimated with partial inputs (${availableToSpend.missingInputs.join(', ')}).`
                      : 'Calculated full-period allowance after budgets, savings & debt.'}
                </Text>
              </View>
            ) : null}

            <Pressable onPress={() => setShowFormula((v) => !v)} style={{ marginTop: 10 }}>
              <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                {showFormula ? 'Hide formula breakdown ↑' : 'How Nemo calculates this ↓'}
              </Text>
            </Pressable>

            {showFormula ? (
              <View style={[styles.formulaBox, { borderTopColor: theme.colors.border }]}>
                <Text style={theme.typography.caption}>{availableToSpend.formulaDescription}</Text>
                <View style={styles.formulaLine}>
                  <Text style={theme.typography.caption}>Recorded monthly income</Text>
                  <Text style={theme.typography.numeric}>
                    {formatMoney(availableToSpend.recordedMonthlyIncome, currency, locale)}
                  </Text>
                </View>
                {availableToSpend.unreceivedExpectedIncome > 0 ? (
                  <View style={styles.formulaLine}>
                    <Text style={theme.typography.caption}>Expected income (not yet received)</Text>
                    <Text style={theme.typography.numeric}>
                      {formatMoney(availableToSpend.unreceivedExpectedIncome, currency, locale)}
                    </Text>
                  </View>
                ) : null}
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
        );
      })()}

      {/* Supported attention and contextual next action */}
      {homePresentation.attention ? (
        <Card
          tone={
            homePresentation.attention.tone === 'negative'
              ? 'coral'
              : homePresentation.attention.tone === 'attention'
                ? 'amber'
                : 'default'
          }
        >
          <View style={[styles.cardTopRow, { alignItems: 'flex-start', gap: 8 }]}>
            <Text style={[theme.typography.h3, { flex: 1, flexShrink: 1 }]}>{homePresentation.attention.title}</Text>
            <ProvenanceBadge provenance={homePresentation.attention.provenance} />
          </View>
          <Text style={[theme.typography.body, { marginTop: 6 }]}>
            {homePresentation.attention.body}
          </Text>
        </Card>
      ) : null}

      {homePresentation.actions.length > 0 ? (
        <Animated.View style={[styles.nextActionCard, entranceStyle]}>
          <Text style={theme.typography.h3}>What should I do next?</Text>
          <View style={styles.actionRow}>
            {homePresentation.actions.map((action) => (
              <PrimaryButton
                key={action.key}
                title={action.label}
                variant={action.key === 'review_plan' ? 'secondary' : 'primary'}
                onPress={() => handleHomeAction(action)}
                style={styles.nextActionButton}
              />
            ))}
          </View>
        </Animated.View>
      ) : null}

      {/* Companion stage integrated with contextual takeaway */}
      {(() => {
        const companionMessage =
          availableToSpend.sufficiencyStatus === 'insufficient'
            ? 'I can help you add the information needed for a safe estimate.'
            : contextualMessage;
        return (
          <CompanionStage
            variant="strip"
            state={contextualNemoState}
            title="Nemo"
            message={companionMessage}
            onPress={() => setActiveTab('Nemo')}
            accessibilityLabel={buildHomeCompanionAccessibilityLabel(companionMessage)}
          />
        );
      })()}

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

      {/* Interactive Money Flow */}
      <Animated.View style={entranceStyle}>
        <MoneyFlowSummary
          transactions={workspace.transactions}
          incomeSources={workspace.incomeSources}
          periodStartIso={period.startIso}
          periodEndIso={period.endIso}
          currency={currency}
          locale={locale}
          periodLabel={currentPeriodLabel}
          onDrillDownActivity={openActivityWithFilter}
        />
      </Animated.View>

      {/* Overall Monthly Budget Ring */}
      {overallBudget ? <Animated.View style={entranceStyle}>
        <Card>
          <View style={styles.sectionHeader}>
            <Text style={theme.typography.h3}>Overall Monthly Budget</Text>
            <Pressable onPress={() => setActiveTab('Plan')}>
              <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                Manage →
              </Text>
            </Pressable>
          </View>
          <View style={{ marginTop: 10 }}>
            <BudgetRingChart
              budgetStatus={overallBudget}
              currency={currency}
              locale={locale}
              onSetupPress={() => setActiveTab('Plan')}
            />
          </View>
        </Card>
      </Animated.View> : null}

      {/* Actual Bank Balance vs Monthly Cashflow */}
      {accounts.length > 0 ? <Card tone="elevated">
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
      </Card> : null}

      {/* Income, Expenses, Savings Trio */}
      {availableToSpend.recordedMonthlyIncome > 0 ||
      availableToSpend.expectedMonthlyIncome > 0 ||
      availableToSpend.recordedMonthlyExpenses > 0 ||
      totalGoalSaved > 0 ? <View style={styles.trioRow}>
        <Card style={styles.trioCard}>
          <Text style={theme.typography.caption}>
            {availableToSpend.recordedMonthlyIncome > 0 || availableToSpend.expectedMonthlyIncome === 0
              ? 'Recorded Income'
              : 'Expected Income'}
          </Text>
          <Text
            style={[
              theme.typography.h3,
              theme.typography.numeric,
              { color: theme.colors.positiveText, marginTop: 4 },
            ]}
          >
            {formatMoney(
              availableToSpend.recordedMonthlyIncome > 0
                ? availableToSpend.recordedMonthlyIncome
                : availableToSpend.expectedMonthlyIncome,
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
      </View> : null}

      {/* Category Spending Breakdown */}
      {categorySpending.length > 0 ? <Card>
        <View style={styles.sectionHeader}>
          <Text style={theme.typography.h3}>Category Spending</Text>
          <Pressable onPress={() => setActiveTab('Activity')}>
            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
              Activity →
            </Text>
          </Pressable>
        </View>
        <View style={styles.listStack}>
            {categorySpending.slice(0, 4).map((item) => (
              <View key={item.category} style={styles.catSpendRow}>
                <CategoryIconBadge category={item.category} kind="expense" />
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={styles.budgetTop}>
                    <Text style={theme.typography.bodyMedium}>{item.category}</Text>
                    <Text style={[theme.typography.caption, theme.typography.numeric]}>
                      {formatMoney(item.spent, currency, locale)} ({item.sharePct}%)
                    </Text>
                  </View>
                  <AnimatedProgressBar
                    pct={item.sharePct}
                    color={theme.colors.primary}
                    height={6}
                  />
                </View>
              </View>
            ))}
        </View>
      </Card> : null}

      {/* Category Budgets Progress */}
      {categoryBudgets.length > 0 ? <Card>
        <View style={styles.sectionHeader}>
          <Text style={theme.typography.h3}>Category Budgets</Text>
          <Pressable onPress={() => setActiveTab('Plan')}>
            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
              Manage →
            </Text>
          </Pressable>
        </View>
        <View style={styles.listStack}>
            {categoryBudgets.slice(0, 4).map((item) => {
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
                  <AnimatedProgressBar pct={item.utilizationPct} color={barColor} />
                </View>
              );
            })}
        </View>
      </Card> : null}

      {/* Personalized Insights */}
      {insights.filter((ins) => ins.id !== homePresentation.attention?.id).length > 0 ? (
        <View style={styles.listStack}>
          <Text style={theme.typography.h3}>Personalised Insights</Text>
          {insights.filter((ins) => ins.id !== homePresentation.attention?.id).map((ins) => (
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
      {recentTxs.length > 0 ? <Card>
        <View style={styles.sectionHeader}>
          <Text style={theme.typography.h3}>Recent Transactions</Text>
          <Pressable onPress={() => setActiveTab('Activity')}>
            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
              View all →
            </Text>
          </Pressable>
        </View>
        <View style={styles.listStack}>
            {recentTxs.map((tx) => (
              <View
                key={tx.id}
                style={[styles.txRow, { borderBottomColor: theme.colors.border }]}
              >
                <CategoryIconBadge
                  category={tx.category}
                  kind={tx.kind}
                  nature={tx.transactionNature}
                />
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
      </Card> : null}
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
  nextActionCard: {
    gap: 10,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  nextActionButton: {
    flexGrow: 1,
    flexBasis: 150,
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
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  catSpendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
