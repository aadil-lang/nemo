import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BudgetRingChart } from '../components/BudgetRingChart';
import { CashFlowWhatIfCard } from '../components/CashFlowWhatIfCard';
import { CategoryIconBadge } from '../components/CategoryIconBadge';
import {
  AnimatedProgressBar,
  Card,
  PrimaryButton,
  ProvenanceBadge,
  StateBanner,
  triggerCalmHaptic,
} from '../components/DesignPrimitives';
import { CompanionStage } from '../components/CompanionStage';
import { NemoCharacter } from '../components/NemoCharacter';
import {
  buildHomeCompanionAccessibilityLabel,
  selectPlanCoachingStrip,
  selectPlanNemoState,
} from '../services/character/nemoCharacterMotion';
import { SegmentedControl, SegmentedOption } from '../components/SegmentedControl';
import {
  computeSavingsGoalProgress,
  getOverallBudgetSummary,
  parseCurrencyInput,
  simulateCategoryBudget,
  simulateGoalContribution,
} from '../services/finance/financeEngine';
import {
  COUNTRIES,
  formatLocalDate,
  formatMoney,
  getFrequencyLabel,
} from '../services/globalisation/locale';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import { IncomeFrequency, IncomeSource } from '../types/domain';

export type PlanSectionKey = 'budgets' | 'goals' | 'accounts';

export const PLAN_SECTIONS: Array<SegmentedOption<PlanSectionKey>> = [
  { key: 'budgets', label: 'Budgets' },
  { key: 'goals', label: 'Goals' },
  { key: 'accounts', label: 'Accounts' },
];

const FREQUENCIES: IncomeFrequency[] = [
  'monthly',
  'biweekly',
  'weekly',
  'quarterly',
  'annual',
  'irregular',
];

export function PlanScreen() {
  const { theme, reducedMotion } = useTheme();
  const {
    workspace,
    availableToSpend,
    budgetStatuses,
    currentPeriodLabel,
    openActivityWithFilter,
    openNemoWithPrompt,
    addIncomeSource,
    updateIncomeSource,
    deleteIncomeSource,
    upsertBudget,
    deleteBudget,
    addSavingsGoal,
    contributeToGoal,
    deleteSavingsGoal,
    addBankAccount,
    deleteBankAccount,
  } = useNemoStore();

  const [section, setSection] = useState<PlanSectionKey>('budgets');
  const sectionFade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reducedMotion) {
      sectionFade.setValue(1);
      return;
    }
    sectionFade.setValue(0.84);
    Animated.timing(sectionFade, {
      toValue: 1,
      duration: theme.motion.fast,
      useNativeDriver: true,
    }).start();
  }, [section, reducedMotion, sectionFade, theme.motion.fast]);

  const [celebrationMsg, setCelebrationMsg] = useState<string | null>(null);

  // Modals
  const [incomeModal, setIncomeModal] = useState(false);
  const [editingIncome, setEditingIncome] = useState<IncomeSource | null>(null);
  const [incName, setIncName] = useState('');
  const [incAmount, setIncAmount] = useState('');
  const [incFreq, setIncFreq] = useState<IncomeFrequency>('monthly');
  const [incCat, setIncCat] = useState('Salary');

  const [budgetModal, setBudgetModal] = useState(false);
  const [budCat, setBudCat] = useState('overall');
  const [budLimit, setBudLimit] = useState('');

  const [goalModal, setGoalModal] = useState(false);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalCurrent, setGoalCurrent] = useState('');
  const [goalDate, setGoalDate] = useState('2027-06-30');

  const [contribGoalId, setContribGoalId] = useState<string | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [whatIfGoalId, setWhatIfGoalId] = useState<string | null>(null);
  const [whatIfMonthlyInput, setWhatIfMonthlyInput] = useState('');
  const [whatIfBudgetId, setWhatIfBudgetId] = useState<string | null>(null);
  const [whatIfBudgetInput, setWhatIfBudgetInput] = useState('');
  const [showCashFlowWhatIf, setShowCashFlowWhatIf] = useState(false);

  const [accountModal, setAccountModal] = useState(false);
  const [accName, setAccName] = useState('');
  const [accInstitution, setAccInstitution] = useState('');
  const [accBalance, setAccBalance] = useState('');

  const [formErr, setFormErr] = useState<string | null>(null);

  if (!workspace) return null;

  const { profile, incomeSources, savingsGoals, accounts } = workspace;
  const countryCfg = COUNTRIES[profile.country];
  const overallBudget = getOverallBudgetSummary(budgetStatuses);
  const categoryBudgets = budgetStatuses.filter(
    (b) => b.budget.category.trim().toLowerCase() !== 'overall',
  );

  const openNewIncome = () => {
    setEditingIncome(null);
    setIncName('');
    setIncAmount('');
    setIncFreq('monthly');
    setIncCat(countryCfg.incomeCategories[0]);
    setFormErr(null);
    setIncomeModal(true);
  };

  const openEditIncome = (src: IncomeSource) => {
    setEditingIncome(src);
    setIncName(src.name);
    setIncAmount(String(src.amount));
    setIncFreq(src.frequency);
    setIncCat(src.category);
    setFormErr(null);
    setIncomeModal(true);
  };

  const handleSaveIncome = async () => {
    const amt = Number(incAmount);
    if (!incName.trim() || !Number.isFinite(amt) || amt <= 0) {
      setFormErr('Enter a name and positive income amount.');
      return;
    }
    try {
      if (editingIncome) {
        await updateIncomeSource(editingIncome.id, {
          name: incName.trim(),
          amount: amt,
          frequency: incFreq,
          category: incCat,
        });
      } else {
        await addIncomeSource({
          name: incName.trim(),
          amount: amt,
          frequency: incFreq,
          category: incCat,
        });
      }
      triggerCalmHaptic('success');
      setIncomeModal(false);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Unable to save income source.');
    }
  };

  const handleSaveBudget = async () => {
    const lim = Number(budLimit);
    if (!Number.isFinite(lim) || lim <= 0) {
      setFormErr('Enter a monthly budget limit greater than zero.');
      return;
    }
    try {
      await upsertBudget({ category: budCat, monthlyLimit: lim });
      triggerCalmHaptic('success');
      setBudgetModal(false);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Unable to save budget.');
    }
  };

  const handleSaveGoal = async () => {
    const target = Number(goalTarget);
    const current = Number(goalCurrent || '0');
    if (!goalTitle.trim() || !Number.isFinite(target) || target <= 0) {
      setFormErr('Enter a goal title and positive target amount.');
      return;
    }
    try {
      const res = await addSavingsGoal({
        title: goalTitle.trim(),
        targetAmount: target,
        currentAmount: Number.isFinite(current) && current >= 0 ? current : 0,
        targetDate: goalDate.trim() || '2027-06-30',
      });
      if (res.achievedMilestone) {
        setCelebrationMsg(`Milestone celebrated! "${goalTitle.trim()}" is already at target.`);
      }
      triggerCalmHaptic('success');
      setGoalModal(false);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Unable to create savings goal.');
    }
  };

  const handleContribute = async () => {
    const amt = Number(contribAmount);
    if (!contribGoalId || !Number.isFinite(amt) || amt <= 0) {
      setFormErr('Enter a positive contribution amount.');
      return;
    }
    try {
      const res = await contributeToGoal(contribGoalId, amt);
      if (res.achievedMilestone) {
        setCelebrationMsg('Savings milestone reached! Nemo is celebrating your progress.');
      }
      triggerCalmHaptic('success');
      setContribGoalId(null);
      setContribAmount('');
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Unable to update savings goal.');
    }
  };

  const handleSaveAccount = async () => {
    const bal = Number(accBalance);
    if (!accName.trim() || !Number.isFinite(bal)) {
      setFormErr('Enter an account name and valid current balance.');
      return;
    }
    try {
      await addBankAccount({
        name: accName.trim(),
        institution: accInstitution.trim() || 'Bank',
        accountType: 'savings',
        currency: profile.currency,
        actualBalance: bal,
        provenance: 'user_entered',
      });
      triggerCalmHaptic('success');
      setAccountModal(false);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Unable to save account.');
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={theme.typography.h1}>Plan</Text>
          <Text style={theme.typography.caption}>
            Income sources, budgets ({currentPeriodLabel}), savings goals & balances
          </Text>
        </View>
        <NemoCharacter
          state={selectPlanNemoState({
            hasGoalMilestoneCelebration: Boolean(celebrationMsg),
            hasOverBudget: budgetStatuses.some((b) => b.status === 'over_budget'),
          })}
          presentation="compact"
        />
      </View>

      {(() => {
        const overBudgetCategories = budgetStatuses
          .filter((b) => b.status === 'over_budget' && b.budget.category !== 'overall')
          .map((b) => b.budget.category);
        const strip = selectPlanCoachingStrip({ celebrationMsg, overBudgetCategories });
        if (!strip) return null;
        return (
          <CompanionStage
            variant="strip"
            state={strip.state}
            title={strip.title}
            message={strip.message}
            onPress={
              strip.prompt
                ? () => openNemoWithPrompt(strip.prompt!)
                : () => setCelebrationMsg(null)
            }
            accessibilityLabel={
              strip.prompt
                ? buildHomeCompanionAccessibilityLabel(strip.message)
                : `Nemo: ${strip.message}. Tap to dismiss.`
            }
          />
        );
      })()}

      <Card style={{ gap: 8, padding: 12 }}>
        <Text style={[theme.typography.caption, { fontWeight: '700', color: theme.colors.textSecondary }]}>
          WHAT IF? SCENARIOS
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() => setShowCashFlowWhatIf((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel="Explore Cash Flow What If scenario"
            style={{
              flex: 1,
              borderWidth: 1,
              borderRadius: 12,
              paddingVertical: 10,
              alignItems: 'center',
              borderColor: showCashFlowWhatIf ? theme.colors.primary : theme.colors.border,
              backgroundColor: showCashFlowWhatIf ? theme.colors.primaryTint : theme.colors.background,
            }}
          >
            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
              Cash Flow
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setShowCashFlowWhatIf(false);
              setSection('budgets');
              if (categoryBudgets[0]) {
                setWhatIfBudgetId(categoryBudgets[0].budget.id);
                setWhatIfBudgetInput(String(categoryBudgets[0].budget.monthlyLimit));
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Explore Budget What If scenario"
            style={{
              flex: 1,
              borderWidth: 1,
              borderRadius: 12,
              paddingVertical: 10,
              alignItems: 'center',
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.background,
            }}
          >
            <Text style={[theme.typography.caption, { color: theme.colors.textPrimary, fontWeight: '600' }]}>
              Budgets
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setShowCashFlowWhatIf(false);
              setSection('goals');
              if (savingsGoals[0]) {
                const p = computeSavingsGoalProgress(savingsGoals[0]);
                setWhatIfGoalId(savingsGoals[0].id);
                setWhatIfMonthlyInput(
                  p.requiredMonthlyContribution > 0 ? String(p.requiredMonthlyContribution) : '',
                );
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Explore Goal What If scenario"
            style={{
              flex: 1,
              borderWidth: 1,
              borderRadius: 12,
              paddingVertical: 10,
              alignItems: 'center',
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.background,
            }}
          >
            <Text style={[theme.typography.caption, { color: theme.colors.textPrimary, fontWeight: '600' }]}>
              Goals
            </Text>
          </Pressable>
        </View>
      </Card>

      {showCashFlowWhatIf ? (
        <CashFlowWhatIfCard
          accounts={accounts}
          currency={profile.currency}
          locale={profile.locale}
          onAskNemo={openNemoWithPrompt}
          onClose={() => setShowCashFlowWhatIf(false)}
        />
      ) : null}

      <SegmentedControl
        options={PLAN_SECTIONS}
        value={section}
        onChange={setSection}
        accessibilityLabel="Plan section"
      />

      <Animated.View style={{ opacity: sectionFade, gap: 14 }}>
        {section === 'budgets' ? (
          <>
            <Card style={{ gap: 10 }}>
              <View style={styles.headerRow}>
                <Text style={theme.typography.h3}>Overall Monthly Budget</Text>
                <PrimaryButton
                  title={overallBudget ? 'Edit' : '+ Overall'}
                  variant="secondary"
                  style={styles.miniBtn}
                  onPress={() => {
                    setBudCat('overall');
                    setBudLimit(
                      overallBudget ? String(overallBudget.budget.monthlyLimit) : '',
                    );
                    setFormErr(null);
                    setBudgetModal(true);
                  }}
                />
              </View>
              <BudgetRingChart
                budgetStatus={overallBudget}
                currency={profile.currency}
                locale={profile.locale}
                onSetupPress={() => {
                  setBudCat('overall');
                  setBudLimit('');
                  setFormErr(null);
                  setBudgetModal(true);
                }}
              />
            </Card>

            <Card style={{ gap: 10 }}>
              <View style={styles.headerRow}>
                <Text style={theme.typography.h3}>Category Budgets</Text>
                <PrimaryButton
                  title="+ Budget"
                  variant="secondary"
                  style={styles.miniBtn}
                  onPress={() => {
                    setBudCat(countryCfg.expenseCategories[0]);
                    setBudLimit('');
                    setFormErr(null);
                    setBudgetModal(true);
                  }}
                />
              </View>
              {categoryBudgets.length === 0 ? (
                <Text style={theme.typography.caption}>
                  No category budgets yet. Add one to enable calm spending warnings.
                </Text>
              ) : (
                categoryBudgets.map((b) => {
                  const tone =
                    b.status === 'over_budget'
                      ? 'coral'
                      : b.status === 'attention'
                        ? 'amber'
                        : 'mint';
                  const barColor =
                    b.status === 'over_budget'
                      ? theme.colors.negativeAccent
                      : b.status === 'attention'
                        ? theme.colors.attentionAccent
                        : theme.colors.primary;
                  return (
                    <Card key={b.budget.id} tone={tone} style={{ gap: 8, padding: 12 }}>
                      <View style={styles.headerRow}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                          <CategoryIconBadge category={b.budget.category} kind="expense" />
                          <Text style={theme.typography.bodyMedium}>{b.budget.category}</Text>
                        </View>
                        <Text style={[theme.typography.caption, theme.typography.numeric]}>
                          {b.utilizationPct}% used
                        </Text>
                      </View>
                      <AnimatedProgressBar
                        pct={b.utilizationPct}
                        color={barColor}
                        trackColor={theme.colors.surface}
                      />
                      <View style={styles.headerRow}>
                        <Text style={[theme.typography.caption, theme.typography.numeric]}>
                          Spent {formatMoney(b.spent, profile.currency, profile.locale)} ·{' '}
                          {b.remaining >= 0
                            ? `${formatMoney(b.remaining, profile.currency, profile.locale)} left`
                            : `${formatMoney(Math.abs(b.remaining), profile.currency, profile.locale)} over`}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 12 }}>
                          <Pressable
                            onPress={() => {
                              if (whatIfBudgetId === b.budget.id) {
                                setWhatIfBudgetId(null);
                              } else {
                                setWhatIfBudgetId(b.budget.id);
                                setWhatIfBudgetInput(String(b.budget.monthlyLimit));
                              }
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={`Toggle What If simulator for ${b.budget.category} budget`}
                          >
                            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                              {whatIfBudgetId === b.budget.id ? 'Hide' : 'What If?'}
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() => openActivityWithFilter('expenses')}
                            accessibilityRole="button"
                            accessibilityLabel={`View ${b.budget.category} expenses in Activity`}
                          >
                            <Text style={[theme.typography.caption, { color: theme.colors.primary }]}>
                              Expenses
                            </Text>
                          </Pressable>
                          {b.status === 'over_budget' || b.status === 'attention' ? (
                            <Pressable
                              onPress={() =>
                                openNemoWithPrompt(
                                  `Help me understand my ${b.budget.category} budget spending (${b.utilizationPct}% used this period).`,
                                )
                              }
                              accessibilityRole="button"
                              accessibilityLabel={`Ask Nemo about ${b.budget.category} budget`}
                            >
                              <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                                Ask Nemo
                              </Text>
                            </Pressable>
                          ) : null}
                          <Pressable
                            onPress={() => {
                              setBudCat(b.budget.category);
                              setBudLimit(String(b.budget.monthlyLimit));
                              setFormErr(null);
                              setBudgetModal(true);
                            }}
                          >
                            <Text style={[theme.typography.caption, { color: theme.colors.primary }]}>
                              Edit
                            </Text>
                          </Pressable>
                          <Pressable onPress={() => deleteBudget(b.budget.id)}>
                            <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>
                              Remove
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                      {whatIfBudgetId === b.budget.id ? (() => {
                        const parsed = parseCurrencyInput(whatIfBudgetInput);
                        const sim = simulateCategoryBudget({
                          currentLimit: b.budget.monthlyLimit,
                          hypotheticalLimit: whatIfBudgetInput.trim() === '' ? 0 : (parsed ?? -1),
                          spent: b.spent,
                          currency: profile.currency,
                          overallBudgetLimit: overallBudget?.budget.monthlyLimit ?? null,
                        });
                        return (
                          <View
                            style={{
                              marginTop: 6,
                              padding: 10,
                              borderRadius: 12,
                              borderWidth: 1,
                              borderColor: theme.colors.border,
                              backgroundColor: theme.colors.background,
                              gap: 8,
                            }}
                          >
                            <Text style={[theme.typography.caption, { fontWeight: '700', color: theme.colors.textPrimary }]}>
                              What If? Category Budget (Projected Allocation)
                            </Text>
                            <TextInput
                              value={whatIfBudgetInput}
                              onChangeText={setWhatIfBudgetInput}
                              keyboardType="numeric"
                              placeholder="Hypothetical budget limit"
                              placeholderTextColor={theme.colors.textMuted}
                              accessibilityLabel={`Hypothetical budget limit for ${b.budget.category}`}
                              style={{
                                borderWidth: 1,
                                borderColor: theme.colors.borderStrong,
                                borderRadius: 10,
                                paddingHorizontal: 10,
                                paddingVertical: 8,
                                color: theme.colors.textPrimary,
                                backgroundColor: theme.colors.surface,
                              }}
                            />
                            {sim.status === 'invalid_input' ? (
                              <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>
                                Enter a valid non-negative amount (no scientific notation).
                              </Text>
                            ) : sim.status === 'zero_budget' ? (
                              <Text style={theme.typography.caption}>
                                At {formatMoney(0, profile.currency, profile.locale)}, actual spending ({formatMoney(sim.spent, profile.currency, profile.locale)}) leaves {formatMoney(sim.hypotheticalRemaining, profile.currency, profile.locale)}.
                              </Text>
                            ) : (
                              <Text style={[theme.typography.caption, theme.typography.numeric]}>
                                {sim.utilizationPct}% used ·{' '}
                                {sim.hypotheticalRemaining >= 0
                                  ? `${formatMoney(sim.hypotheticalRemaining, profile.currency, profile.locale)} left`
                                  : `${formatMoney(Math.abs(sim.hypotheticalRemaining), profile.currency, profile.locale)} over`}
                                {sim.limitDelta !== 0
                                  ? ` (${sim.limitDelta > 0 ? '+' : ''}${formatMoney(sim.limitDelta, profile.currency, profile.locale)} vs current)`
                                  : ' (same as current)'}
                              </Text>
                            )}
                            <Text style={[theme.typography.caption, { color: theme.colors.textMuted }]}>
                              {sim.disclosure}
                            </Text>
                            <View style={{ flexDirection: 'row', gap: 14 }}>
                              <Pressable
                                onPress={() => setWhatIfBudgetInput(String(b.budget.monthlyLimit))}
                                accessibilityRole="button"
                                accessibilityLabel={`Reset ${b.budget.category} budget simulation`}
                              >
                                <Text style={[theme.typography.caption, { color: theme.colors.textSecondary, fontWeight: '600' }]}>
                                  Reset
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() =>
                                  openNemoWithPrompt(
                                    `Help me evaluate changing my "${b.budget.category}" budget from ${formatMoney(b.budget.monthlyLimit, profile.currency, profile.locale)} to ${formatMoney(sim.hypotheticalLimit, profile.currency, profile.locale)} (actual spending: ${formatMoney(sim.spent, profile.currency, profile.locale)}).`,
                                  )
                                }
                                accessibilityRole="button"
                                accessibilityLabel={`Ask Nemo about ${b.budget.category} budget simulation`}
                              >
                                <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                                  Ask Nemo
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        );
                      })() : null}
                    </Card>
                  );
                })
              )}
            </Card>
          </>
        ) : null}

        {section === 'goals' ? (
          <Card style={{ gap: 10 }}>
            <View style={styles.headerRow}>
              <Text style={theme.typography.h3}>Savings Goals</Text>
              <PrimaryButton
                title="+ Goal"
                variant="secondary"
                style={styles.miniBtn}
                onPress={() => {
                  setGoalTitle('');
                  setGoalTarget('');
                  setGoalCurrent('0');
                  setFormErr(null);
                  setGoalModal(true);
                }}
              />
            </View>
            {savingsGoals.length === 0 ? (
              <Text style={theme.typography.caption}>
                No savings goals yet. Set a target amount and date to track steady progress.
              </Text>
            ) : (
              savingsGoals.map((goal) => {
                const p = computeSavingsGoalProgress(goal);
                return (
                  <Card
                    key={goal.id}
                    tone={p.isAchieved ? 'mint' : 'elevated'}
                    style={{ gap: 8, padding: 12 }}
                  >
                    <View style={styles.headerRow}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        <CategoryIconBadge category="Savings" nature="savings_contribution" />
                        <Text style={theme.typography.bodyMedium}>{goal.title}</Text>
                      </View>
                      <Text style={[theme.typography.caption, theme.typography.numeric]}>
                        {p.progressPct}%
                      </Text>
                    </View>
                    <AnimatedProgressBar
                      pct={p.progressPct}
                      color={theme.colors.primary}
                      trackColor={theme.colors.surface}
                    />
                    <Text style={[theme.typography.caption, theme.typography.numeric]}>
                      {formatMoney(goal.currentAmount, profile.currency, profile.locale)} of{' '}
                      {formatMoney(goal.targetAmount, profile.currency, profile.locale)} · Target{' '}
                      {formatLocalDate(goal.targetDate, profile.locale)}
                    </Text>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
                      <View style={{ flexDirection: 'row', gap: 14 }}>
                        <Pressable
                          onPress={() => {
                            setContribGoalId(goal.id);
                            setContribAmount('');
                            setFormErr(null);
                          }}
                        >
                          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '700' }]}>
                            + Add Savings
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            if (whatIfGoalId === goal.id) {
                              setWhatIfGoalId(null);
                            } else {
                              setWhatIfGoalId(goal.id);
                              setWhatIfMonthlyInput(
                                p.requiredMonthlyContribution > 0
                                  ? String(p.requiredMonthlyContribution)
                                  : '',
                              );
                            }
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`Toggle What If simulator for ${goal.title}`}
                        >
                          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                            {whatIfGoalId === goal.id ? 'Hide What If?' : 'What If?'}
                          </Text>
                        </Pressable>
                      </View>
                      <Pressable onPress={() => deleteSavingsGoal(goal.id)}>
                        <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>
                          Delete
                        </Text>
                      </Pressable>
                    </View>
                    {whatIfGoalId === goal.id ? (() => {
                      const parsedInput = Number(whatIfMonthlyInput.trim());
                      const sim = simulateGoalContribution(
                        goal,
                        whatIfMonthlyInput.trim() === '' ? 0 : parsedInput,
                        {
                          baselineMonthlyContribution:
                            p.requiredMonthlyContribution > 0 ? p.requiredMonthlyContribution : null,
                        },
                      );
                      return (
                        <View
                          style={{
                            marginTop: 8,
                            padding: 10,
                            borderRadius: 12,
                            borderWidth: 1,
                            borderColor: theme.colors.border,
                            backgroundColor: theme.colors.background,
                            gap: 8,
                          }}
                        >
                          <Text style={[theme.typography.caption, { fontWeight: '700', color: theme.colors.textPrimary }]}>
                            What If? Monthly Contribution (Projected)
                          </Text>
                          <TextInput
                            value={whatIfMonthlyInput}
                            onChangeText={setWhatIfMonthlyInput}
                            keyboardType="numeric"
                            placeholder="Hypothetical monthly amount"
                            placeholderTextColor={theme.colors.textMuted}
                            accessibilityLabel={`Hypothetical monthly contribution for ${goal.title}`}
                            style={{
                              borderWidth: 1,
                              borderColor: theme.colors.borderStrong,
                              borderRadius: 10,
                              paddingHorizontal: 10,
                              paddingVertical: 8,
                              color: theme.colors.textPrimary,
                              backgroundColor: theme.colors.surface,
                            }}
                          />
                          {sim.status === 'already_achieved' ? (
                            <Text style={theme.typography.caption}>
                              This goal is already at or above its target amount.
                            </Text>
                          ) : sim.status === 'invalid_input' ? (
                            <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>
                              Enter a valid non-negative monthly amount to project completion.
                            </Text>
                          ) : sim.status === 'zero_contribution' ? (
                            <Text style={theme.typography.caption}>
                              At {formatMoney(0, profile.currency, profile.locale)}/mo, remaining balance ({formatMoney(sim.remainingAmount, profile.currency, profile.locale)}) has no projected completion date.
                            </Text>
                          ) : sim.status === 'overflow' ? (
                            <Text style={theme.typography.caption}>
                              This amount exceeds the 100-year projection limit.
                            </Text>
                          ) : (
                            <Text style={[theme.typography.caption, theme.typography.numeric]}>
                              Estimated completion: {sim.estimatedMonthsToComplete}{' '}
                              {sim.estimatedMonthsToComplete === 1 ? 'month' : 'months'}
                              {sim.monthDeltaVsBaseline !== null && sim.monthDeltaVsBaseline !== 0
                                ? ` (${sim.monthDeltaVsBaseline < 0 ? `${Math.abs(sim.monthDeltaVsBaseline)} mo sooner` : `${sim.monthDeltaVsBaseline} mo later`} than target pace)`
                                : sim.baselineMonthlyContribution !== null
                                  ? ' (matches target pace)'
                                  : ' (baseline unavailable)'}
                            </Text>
                          )}
                          <Text style={[theme.typography.caption, { color: theme.colors.textMuted }]}>
                            {sim.disclosure}
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 14 }}>
                            <Pressable
                              onPress={() =>
                                setWhatIfMonthlyInput(
                                  p.requiredMonthlyContribution > 0
                                    ? String(p.requiredMonthlyContribution)
                                    : '',
                                )
                              }
                              accessibilityRole="button"
                              accessibilityLabel="Reset What If simulation"
                            >
                              <Text style={[theme.typography.caption, { color: theme.colors.textSecondary, fontWeight: '600' }]}>
                                Reset
                              </Text>
                            </Pressable>
                            <Pressable
                              onPress={() =>
                                openNemoWithPrompt(
                                  `Help me evaluate contributing ${formatMoney(sim.hypotheticalMonthlyContribution, profile.currency, profile.locale)}/month toward "${goal.title}" (estimated ${sim.estimatedMonthsToComplete ?? 'unknown'} months at 0% return).`,
                                )
                              }
                              accessibilityRole="button"
                              accessibilityLabel={`Ask Nemo about ${goal.title} simulation`}
                            >
                              <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                                Ask Nemo
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      );
                    })() : null}
                  </Card>
                );
              })
            )}
          </Card>
        ) : null}

        {section === 'accounts' ? (
          <>
            <Card style={{ gap: 10 }}>
              <View style={styles.headerRow}>
                <View style={{ flex: 1 }}>
                  <Text style={theme.typography.h3}>Actual Account Balances</Text>
                  <Text style={theme.typography.caption}>
                    Kept distinct from monthly cashflow estimates
                  </Text>
                </View>
                <PrimaryButton
                  title="+ Account"
                  variant="secondary"
                  style={styles.miniBtn}
                  onPress={() => {
                    setAccName('');
                    setAccInstitution('');
                    setAccBalance('');
                    setFormErr(null);
                    setAccountModal(true);
                  }}
                />
              </View>
              {accounts.length === 0 ? (
                <Text style={theme.typography.caption}>No bank accounts recorded yet.</Text>
              ) : (
                accounts.map((acc) => (
                  <View key={acc.id} style={[styles.rowItem, { borderBottomColor: theme.colors.border }]}>
                    <CategoryIconBadge category={acc.accountType} kind="income" />
                    <View style={{ flex: 1 }}>
                      <Text style={theme.typography.bodyMedium}>{acc.name}</Text>
                      <Text style={theme.typography.caption}>{acc.institution}</Text>
                      <ProvenanceBadge provenance={acc.provenance} />
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Text style={[theme.typography.bodyMedium, theme.typography.numeric]}>
                        {formatMoney(acc.actualBalance, acc.currency, profile.locale)}
                      </Text>
                      <Pressable onPress={() => deleteBankAccount(acc.id)}>
                        <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>Remove</Text>
                      </Pressable>
                    </View>
                  </View>
                ))
              )}
            </Card>

            <Card style={{ gap: 10 }}>
              <View style={styles.headerRow}>
                <View style={{ flex: 1 }}>
                  <Text style={theme.typography.h3}>Income Sources</Text>
                  {availableToSpend ? (
                    <Text style={theme.typography.caption}>
                      Expected {formatMoney(availableToSpend.expectedMonthlyIncome, profile.currency, profile.locale)}/mo · Received {formatMoney(availableToSpend.recordedMonthlyIncome, profile.currency, profile.locale)}
                    </Text>
                  ) : null}
                </View>
                <PrimaryButton
                  title="+ Income"
                  variant="secondary"
                  style={styles.miniBtn}
                  onPress={openNewIncome}
                />
              </View>
              {incomeSources.length === 0 ? (
                <Text style={theme.typography.caption}>
                  Add recurring or irregular income sources so Nemo can calculate Available-to-Spend.
                </Text>
              ) : (
                incomeSources.map((src) => (
                  <View key={src.id} style={[styles.rowItem, { borderBottomColor: theme.colors.border }]}>
                    <CategoryIconBadge category={src.category} kind="income" />
                    <View style={{ flex: 1 }}>
                      <Text style={theme.typography.bodyMedium}>{src.name}</Text>
                      <Text style={theme.typography.caption}>
                        {getFrequencyLabel(src.frequency, profile.country)} · {src.category}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Text style={[theme.typography.bodyMedium, theme.typography.numeric]}>
                        {formatMoney(src.amount, profile.currency, profile.locale)}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 12 }}>
                        <Pressable onPress={() => openEditIncome(src)}>
                          <Text style={[theme.typography.caption, { color: theme.colors.primary }]}>Edit</Text>
                        </Pressable>
                        <Pressable onPress={() => deleteIncomeSource(src.id)}>
                          <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>Delete</Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                ))
              )}
            </Card>
          </>
        ) : null}
      </Animated.View>

      {/* Income Modal */}
      <Modal visible={incomeModal} transparent animationType="fade" onRequestClose={() => setIncomeModal(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.cardLarge }]}>
            <Text style={theme.typography.h2}>{editingIncome ? 'Edit Income Source' : 'Add Income Source'}</Text>
            {formErr ? <StateBanner kind="error" title="Check input" message={formErr} /> : null}
            <TextInput
              value={incName}
              onChangeText={setIncName}
              placeholder="e.g. Primary Salary"
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <TextInput
              value={incAmount}
              onChangeText={setIncAmount}
              keyboardType="decimal-pad"
              placeholder={`Amount (${profile.currency})`}
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, theme.typography.numeric, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <View style={styles.chipWrap}>
              {FREQUENCIES.map((f) => (
                <Pressable
                  key={f}
                  onPress={() => setIncFreq(f)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: incFreq === f ? theme.colors.primaryTint : theme.colors.background,
                      borderColor: incFreq === f ? theme.colors.primary : theme.colors.border,
                    },
                  ]}
                >
                  <Text style={theme.typography.caption}>{getFrequencyLabel(f, profile.country)}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="ghost" onPress={() => setIncomeModal(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Save" onPress={handleSaveIncome} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Budget Modal */}
      <Modal visible={budgetModal} transparent animationType="fade" onRequestClose={() => setBudgetModal(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.cardLarge }]}>
            <Text style={theme.typography.h2}>Set Monthly Budget</Text>
            {formErr ? <StateBanner kind="error" title="Check input" message={formErr} /> : null}
            <View style={styles.chipWrap}>
              {['overall', ...countryCfg.expenseCategories].map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setBudCat(c)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: budCat === c ? theme.colors.primaryTint : theme.colors.background,
                      borderColor: budCat === c ? theme.colors.primary : theme.colors.border,
                    },
                  ]}
                >
                  <Text style={theme.typography.caption}>{c === 'overall' ? 'Overall Monthly' : c}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              value={budLimit}
              onChangeText={setBudLimit}
              keyboardType="decimal-pad"
              placeholder={`Monthly limit (${profile.currency})`}
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, theme.typography.numeric, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="ghost" onPress={() => setBudgetModal(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Save Budget" onPress={handleSaveBudget} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Goal Modal */}
      <Modal visible={goalModal} transparent animationType="fade" onRequestClose={() => setGoalModal(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.cardLarge }]}>
            <Text style={theme.typography.h2}>Create Savings Goal</Text>
            {formErr ? <StateBanner kind="error" title="Check input" message={formErr} /> : null}
            <TextInput
              value={goalTitle}
              onChangeText={setGoalTitle}
              placeholder="Goal title (e.g. Emergency Fund)"
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <TextInput
              value={goalTarget}
              onChangeText={setGoalTarget}
              keyboardType="decimal-pad"
              placeholder={`Target amount (${profile.currency})`}
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, theme.typography.numeric, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <TextInput
              value={goalCurrent}
              onChangeText={setGoalCurrent}
              keyboardType="decimal-pad"
              placeholder={`Starting amount (${profile.currency})`}
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, theme.typography.numeric, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <TextInput
              value={goalDate}
              onChangeText={setGoalDate}
              placeholder="Target date YYYY-MM-DD"
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, theme.typography.numeric, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="ghost" onPress={() => setGoalModal(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Create Goal" onPress={handleSaveGoal} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Contribute to Goal Modal */}
      <Modal visible={Boolean(contribGoalId)} transparent animationType="fade" onRequestClose={() => setContribGoalId(null)}>
        <View style={styles.backdrop}>
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.cardLarge }]}>
            <Text style={theme.typography.h2}>Add to Savings Goal</Text>
            {formErr ? <StateBanner kind="error" title="Check input" message={formErr} /> : null}
            <TextInput
              value={contribAmount}
              onChangeText={setContribAmount}
              keyboardType="decimal-pad"
              placeholder={`Contribution (${profile.currency})`}
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, theme.typography.numeric, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="ghost" onPress={() => setContribGoalId(null)} style={{ flex: 1 }} />
              <PrimaryButton title="Add Savings" onPress={handleContribute} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Account Balance Modal */}
      <Modal visible={accountModal} transparent animationType="fade" onRequestClose={() => setAccountModal(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.cardLarge }]}>
            <Text style={theme.typography.h2}>Add Account Balance</Text>
            {formErr ? <StateBanner kind="error" title="Check input" message={formErr} /> : null}
            <TextInput
              value={accName}
              onChangeText={setAccName}
              placeholder="Account nickname (e.g. Savings Account)"
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <TextInput
              value={accInstitution}
              onChangeText={setAccInstitution}
              placeholder="Bank / Institution"
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <TextInput
              value={accBalance}
              onChangeText={setAccBalance}
              keyboardType="decimal-pad"
              placeholder={`Current balance (${profile.currency})`}
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, theme.typography.numeric, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="ghost" onPress={() => setAccountModal(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Save Account" onPress={handleSaveAccount} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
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
    gap: 8,
  },
  miniBtn: {
    minHeight: 38,
    paddingHorizontal: 14,
    paddingVertical: 7,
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
  rowItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 34, 0.45)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    borderWidth: 1,
    padding: 20,
    gap: 10,
    maxWidth: 500,
    width: '100%',
    alignSelf: 'center',
  },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
});
