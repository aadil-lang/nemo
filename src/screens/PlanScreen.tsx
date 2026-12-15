import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Card,
  PrimaryButton,
  ProvenanceBadge,
  StateBanner,
  triggerCalmHaptic,
} from '../components/DesignPrimitives';
import { NemoCharacter } from '../components/NemoCharacter';
import { computeSavingsGoalProgress } from '../services/finance/financeEngine';
import {
  COUNTRIES,
  formatLocalDate,
  formatMoney,
  getFrequencyLabel,
} from '../services/globalisation/locale';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import { IncomeFrequency, IncomeSource } from '../types/domain';

const FREQUENCIES: IncomeFrequency[] = [
  'monthly',
  'biweekly',
  'weekly',
  'quarterly',
  'annual',
  'irregular',
];

export function PlanScreen() {
  const { theme } = useTheme();
  const {
    workspace,
    budgetStatuses,
    currentPeriodLabel,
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

  const [accountModal, setAccountModal] = useState(false);
  const [accName, setAccName] = useState('');
  const [accInstitution, setAccInstitution] = useState('');
  const [accBalance, setAccBalance] = useState('');

  const [formErr, setFormErr] = useState<string | null>(null);

  if (!workspace) return null;

  const { profile, incomeSources, savingsGoals, accounts } = workspace;
  const countryCfg = COUNTRIES[profile.country];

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
  };

  const handleSaveBudget = async () => {
    const lim = Number(budLimit);
    if (!Number.isFinite(lim) || lim <= 0) {
      setFormErr('Enter a monthly budget limit greater than zero.');
      return;
    }
    await upsertBudget({ category: budCat, monthlyLimit: lim });
    triggerCalmHaptic('success');
    setBudgetModal(false);
  };

  const handleSaveGoal = async () => {
    const target = Number(goalTarget);
    const current = Number(goalCurrent || '0');
    if (!goalTitle.trim() || !Number.isFinite(target) || target <= 0) {
      setFormErr('Enter a goal title and positive target amount.');
      return;
    }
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
  };

  const handleContribute = async () => {
    const amt = Number(contribAmount);
    if (!contribGoalId || !Number.isFinite(amt) || amt <= 0) {
      setFormErr('Enter a positive contribution amount.');
      return;
    }
    const res = await contributeToGoal(contribGoalId, amt);
    if (res.achievedMilestone) {
      setCelebrationMsg('Savings milestone reached! Nemo is celebrating your progress.');
    }
    triggerCalmHaptic('success');
    setContribGoalId(null);
    setContribAmount('');
  };

  const handleSaveAccount = async () => {
    const bal = Number(accBalance);
    if (!accName.trim() || !Number.isFinite(bal)) {
      setFormErr('Enter an account name and valid current balance.');
      return;
    }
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
          state={celebrationMsg ? 'celebrating' : 'idle'}
          presentation="compact"
        />
      </View>

      {celebrationMsg ? (
        <StateBanner
          kind="success"
          title="Milestone Celebration"
          message={celebrationMsg}
          actionLabel="Dismiss"
          onAction={() => setCelebrationMsg(null)}
        />
      ) : null}

      {/* Budgets Section */}
      <Card style={{ gap: 10 }}>
        <View style={styles.headerRow}>
          <Text style={theme.typography.h3}>Budgets</Text>
          <PrimaryButton
            title="+ Budget"
            variant="secondary"
            style={styles.miniBtn}
            onPress={() => {
              setBudCat('overall');
              setBudLimit('');
              setFormErr(null);
              setBudgetModal(true);
            }}
          />
        </View>
        {budgetStatuses.length === 0 ? (
          <Text style={theme.typography.caption}>
            No monthly or category budgets yet. Add one to enable calm spending warnings.
          </Text>
        ) : (
          budgetStatuses.map((b) => {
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
              <Card key={b.budget.id} tone={tone} style={{ gap: 6, padding: 12 }}>
                <View style={styles.headerRow}>
                  <Text style={theme.typography.bodyMedium}>
                    {b.budget.category === 'overall' ? 'Overall Monthly Budget' : b.budget.category}
                  </Text>
                  <Text style={[theme.typography.caption, theme.typography.numeric]}>
                    {b.utilizationPct}% used
                  </Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: theme.colors.surface }]}>
                  <View
                    style={[
                      styles.barFill,
                      { width: `${Math.min(100, b.utilizationPct)}%`, backgroundColor: barColor },
                    ]}
                  />
                </View>
                <View style={styles.headerRow}>
                  <Text style={[theme.typography.caption, theme.typography.numeric]}>
                    Spent {formatMoney(b.spent, profile.currency, profile.locale)} ·{' '}
                    {b.remaining >= 0
                      ? `${formatMoney(b.remaining, profile.currency, profile.locale)} left`
                      : `${formatMoney(Math.abs(b.remaining), profile.currency, profile.locale)} over`}
                  </Text>
                  <Pressable onPress={() => deleteBudget(b.budget.id)}>
                    <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>
                      Remove
                    </Text>
                  </Pressable>
                </View>
              </Card>
            );
          })
        )}
      </Card>

      {/* Savings Goals Section */}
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
                style={{ gap: 6, padding: 12 }}
              >
                <View style={styles.headerRow}>
                  <Text style={theme.typography.bodyMedium}>{goal.title}</Text>
                  <Text style={[theme.typography.caption, theme.typography.numeric]}>
                    {p.progressPct}%
                  </Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: theme.colors.surface }]}>
                  <View
                    style={[
                      styles.barFill,
                      {
                        width: `${Math.min(100, p.progressPct)}%`,
                        backgroundColor: theme.colors.primary,
                      },
                    ]}
                  />
                </View>
                <Text style={[theme.typography.caption, theme.typography.numeric]}>
                  {formatMoney(goal.currentAmount, profile.currency, profile.locale)} of{' '}
                  {formatMoney(goal.targetAmount, profile.currency, profile.locale)} · Target{' '}
                  {formatLocalDate(goal.targetDate, profile.locale)}
                </Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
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
                  <Pressable onPress={() => deleteSavingsGoal(goal.id)}>
                    <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>
                      Delete
                    </Text>
                  </Pressable>
                </View>
              </Card>
            );
          })
        )}
      </Card>

      {/* Income Sources Section */}
      <Card style={{ gap: 10 }}>
        <View style={styles.headerRow}>
          <Text style={theme.typography.h3}>Income Sources</Text>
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

      {/* Account Balances Section */}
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
            variant="ghost"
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
              <View style={{ flex: 1 }}>
                <Text style={theme.typography.bodyMedium}>{acc.name}</Text>
                <Text style={theme.typography.caption}>{acc.institution}</Text>
                <ProvenanceBadge provenance={acc.provenance} />
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={[theme.typography.bodyMedium, theme.typography.numeric]}>
                  {formatMoney(acc.actualBalance, profile.currency, profile.locale)}
                </Text>
                <Pressable onPress={() => deleteBankAccount(acc.id)}>
                  <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>Remove</Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </Card>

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
