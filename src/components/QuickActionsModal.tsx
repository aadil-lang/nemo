import React, { useEffect, useState } from 'react';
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
import { PrimaryButton, StateBanner, triggerCalmHaptic } from './DesignPrimitives';
import { NemoCharacter } from './NemoCharacter';
import { validateTransactionDomainRules } from '../services/finance/financeEngine';
import { COUNTRIES, formatMoney, getFrequencyLabel } from '../services/globalisation/locale';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IncomeFrequency } from '../types/domain';

export type QuickMode = 'menu' | 'expense' | 'income' | 'transfer';

const FREQUENCIES: IncomeFrequency[] = [
  'monthly',
  'biweekly',
  'weekly',
  'quarterly',
  'annual',
  'irregular',
];

export function QuickActionsModal({
  visible,
  initialMode = 'menu',
  onClose,
}: {
  visible: boolean;
  initialMode?: QuickMode;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    workspace,
    addTransaction,
    addIncomeSource,
    setActiveTab,
  } = useNemoStore();

  const [mode, setMode] = useState<QuickMode>(initialMode);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [frequency, setFrequency] = useState<IncomeFrequency>('monthly');
  const [accountId, setAccountId] = useState<string>('');
  const [destinationAccountId, setDestinationAccountId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible || !workspace) return;
    const countryCfg = COUNTRIES[workspace.profile.country] ?? COUNTRIES.IN;
    setMode(initialMode);
    setAmount('');
    setDescription('');
    setError(null);
    setCategory(
      initialMode === 'income'
        ? countryCfg.incomeCategories[0]
        : initialMode === 'transfer'
          ? 'Transfer'
          : countryCfg.expenseCategories[0],
    );
    const accs = workspace.accounts;
    setAccountId(accs[0]?.id ?? '');
    setDestinationAccountId(accs[1]?.id ?? accs[0]?.id ?? '');
  }, [visible, initialMode, workspace]);

  if (!workspace) return null;

  const countryCfg = COUNTRIES[workspace.profile.country] ?? COUNTRIES.IN;
  const accounts = workspace.accounts;
  const categories =
    mode === 'income' ? countryCfg.incomeCategories : countryCfg.expenseCategories;

  const resetAndClose = () => {
    setMode('menu');
    setAmount('');
    setDescription('');
    setCategory('');
    setError(null);
    onClose();
  };

  const handleSave = async () => {
    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a valid amount greater than zero.');
      return;
    }
    const chosenCat = category || categories[0];
    setSaving(true);
    setError(null);
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      if (mode === 'transfer') {
        if (accounts.length < 2) {
          throw new Error('Add at least two accounts in Plan before recording an internal transfer.');
        }
        if (!accountId || !destinationAccountId) {
          throw new Error('Select both a source and destination account.');
        }
        validateTransactionDomainRules(
          {
            kind: 'expense',
            transactionNature: 'internal_transfer',
            amount: parsed,
            currency: workspace.profile.currency,
            accountId,
            destinationAccountId,
          },
          accounts,
          workspace.transactions,
        );
        await addTransaction({
          kind: 'expense',
          transactionNature: 'internal_transfer',
          amount: parsed,
          category: 'Transfer',
          description: description.trim() || 'Internal transfer',
          occurredAt: todayIso,
          accountId,
          destinationAccountId,
        });
      } else if (mode === 'expense') {
        await addTransaction({
          kind: 'expense',
          transactionNature: 'standard',
          amount: parsed,
          category: chosenCat,
          description: description.trim() || chosenCat,
          occurredAt: todayIso,
          accountId: accountId || undefined,
        });
      } else if (mode === 'income') {
        await addIncomeSource({
          name: description.trim() || chosenCat,
          amount: parsed,
          frequency,
          category: chosenCat,
        });
        await addTransaction({
          kind: 'income',
          transactionNature: 'standard',
          amount: parsed,
          category: chosenCat,
          description: description.trim() || chosenCat,
          occurredAt: todayIso,
          accountId: accountId || undefined,
        });
      }
      triggerCalmHaptic('success');
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save entry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={resetAndClose}>
      <KeyboardAvoidingView
        style={[styles.backdrop, { paddingBottom: Math.max(16, insets.bottom) }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={resetAndClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.cardLarge,
            },
          ]}
        >
          {mode === 'menu' ? (
            <View style={styles.menuStack}>
              <NemoCharacter
                state="idle"
                presentation="compact"
                message="What would you like to do?"
              />
              <PrimaryButton
                title="Add Expense"
                onPress={() => {
                  setCategory(countryCfg.expenseCategories[0]);
                  setMode('expense');
                }}
              />
              <PrimaryButton
                title="Add Income"
                variant="secondary"
                onPress={() => {
                  setCategory(countryCfg.incomeCategories[0]);
                  setMode('income');
                }}
              />
              <PrimaryButton
                title="Transfer Between Accounts"
                variant="secondary"
                onPress={() => {
                  setCategory('Transfer');
                  setMode('transfer');
                }}
              />
              <PrimaryButton
                title="Ask Nemo"
                variant="ghost"
                onPress={() => {
                  resetAndClose();
                  setActiveTab('Nemo');
                }}
              />
              <PrimaryButton title="Close" variant="ghost" onPress={resetAndClose} />
            </View>
          ) : (
            <ScrollView
              contentContainerStyle={styles.formStack}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            >
              <Text style={theme.typography.h2}>
                {mode === 'expense'
                  ? 'Add Expense'
                  : mode === 'income'
                    ? 'Add Income'
                    : 'Internal Transfer'}
              </Text>
              {error ? <StateBanner kind="error" title="Check entry" message={error} /> : null}

              {mode === 'transfer' && accounts.length < 2 ? (
                <StateBanner
                  kind="attention"
                  title="Two accounts needed"
                  message="Add at least two accounts in Plan → Accounts & Income to transfer between them."
                  actionLabel="Open Plan"
                  onAction={() => {
                    resetAndClose();
                    setActiveTab('Plan');
                  }}
                />
              ) : null}

              <Text style={theme.typography.label}>
                AMOUNT ({workspace.profile.currency})
              </Text>
              <TextInput
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.input,
                  theme.typography.numeric,
                  {
                    color: theme.colors.textPrimary,
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              />

              <Text style={theme.typography.label}>DESCRIPTION</Text>
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder={
                  mode === 'expense'
                    ? 'e.g. Groceries, metro card'
                    : mode === 'income'
                      ? 'e.g. Monthly salary'
                      : 'e.g. Move to savings'
                }
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.input,
                  {
                    color: theme.colors.textPrimary,
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              />

              {mode === 'transfer' && accounts.length > 0 ? (
                <>
                  <Text style={theme.typography.label}>FROM ACCOUNT</Text>
                  <View style={styles.chipWrap}>
                    {accounts.map((acc) => {
                      const active = accountId === acc.id;
                      return (
                        <Pressable
                          key={`src-${acc.id}`}
                          onPress={() => setAccountId(acc.id)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active
                                ? theme.colors.primaryTint
                                : theme.colors.background,
                              borderColor: active
                                ? theme.colors.primary
                                : theme.colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              theme.typography.caption,
                              {
                                color: active
                                  ? theme.colors.primary
                                  : theme.colors.textSecondary,
                                fontWeight: active ? '700' : '400',
                              },
                            ]}
                          >
                            {acc.name} ({formatMoney(acc.actualBalance, acc.currency, workspace.profile.locale)})
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={theme.typography.label}>TO ACCOUNT</Text>
                  <View style={styles.chipWrap}>
                    {accounts.map((acc) => {
                      const active = destinationAccountId === acc.id;
                      return (
                        <Pressable
                          key={`dst-${acc.id}`}
                          onPress={() => setDestinationAccountId(acc.id)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active
                                ? theme.colors.primaryTint
                                : theme.colors.background,
                              borderColor: active
                                ? theme.colors.primary
                                : theme.colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              theme.typography.caption,
                              {
                                color: active
                                  ? theme.colors.primary
                                  : theme.colors.textSecondary,
                                fontWeight: active ? '700' : '400',
                              },
                            ]}
                          >
                            {acc.name} ({acc.currency})
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}

              {mode !== 'transfer' ? (
                <>
                  <Text style={theme.typography.label}>CATEGORY</Text>
                  <View style={styles.chipWrap}>
                    {categories.map((cat) => {
                      const active = (category || categories[0]) === cat;
                      return (
                        <Pressable
                          key={cat}
                          onPress={() => setCategory(cat)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active
                                ? theme.colors.primaryTint
                                : theme.colors.background,
                              borderColor: active
                                ? theme.colors.primary
                                : theme.colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              theme.typography.caption,
                              {
                                color: active
                                  ? theme.colors.primary
                                  : theme.colors.textSecondary,
                                fontWeight: active ? '700' : '400',
                              },
                            ]}
                          >
                            {cat}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {accounts.length > 0 ? (
                    <>
                      <Text style={theme.typography.label}>ACCOUNT (OPTIONAL)</Text>
                      <View style={styles.chipWrap}>
                        <Pressable
                          onPress={() => setAccountId('')}
                          style={[
                            styles.chip,
                            {
                              backgroundColor:
                                accountId === ''
                                  ? theme.colors.primaryTint
                                  : theme.colors.background,
                              borderColor:
                                accountId === ''
                                  ? theme.colors.primary
                                  : theme.colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              theme.typography.caption,
                              {
                                color:
                                  accountId === ''
                                    ? theme.colors.primary
                                    : theme.colors.textSecondary,
                                fontWeight: accountId === '' ? '700' : '400',
                              },
                            ]}
                          >
                            None
                          </Text>
                        </Pressable>
                        {accounts.map((acc) => {
                          const active = accountId === acc.id;
                          return (
                            <Pressable
                              key={`acc-${acc.id}`}
                              onPress={() => setAccountId(acc.id)}
                              style={[
                                styles.chip,
                                {
                                  backgroundColor: active
                                    ? theme.colors.primaryTint
                                    : theme.colors.background,
                                  borderColor: active
                                    ? theme.colors.primary
                                    : theme.colors.border,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  theme.typography.caption,
                                  {
                                    color: active
                                      ? theme.colors.primary
                                      : theme.colors.textSecondary,
                                    fontWeight: active ? '700' : '400',
                                  },
                                ]}
                              >
                                {acc.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </>
                  ) : null}
                </>
              ) : null}

              {mode === 'income' ? (
                <>
                  <Text style={theme.typography.label}>FREQUENCY</Text>
                  <View style={styles.chipWrap}>
                    {FREQUENCIES.map((freq) => {
                      const active = frequency === freq;
                      return (
                        <Pressable
                          key={freq}
                          onPress={() => setFrequency(freq)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active
                                ? theme.colors.primaryTint
                                : theme.colors.background,
                              borderColor: active
                                ? theme.colors.primary
                                : theme.colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              theme.typography.caption,
                              {
                                color: active
                                  ? theme.colors.primary
                                  : theme.colors.textSecondary,
                                fontWeight: active ? '700' : '400',
                              },
                            ]}
                          >
                            {getFrequencyLabel(freq, workspace.profile.country)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}

              <View style={styles.rowActions}>
                <PrimaryButton
                  title="Back"
                  variant="ghost"
                  onPress={() => {
                    setError(null);
                    setMode('menu');
                  }}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  title={
                    mode === 'expense'
                      ? 'Save Expense'
                      : mode === 'income'
                        ? 'Save Income'
                        : 'Save Transfer'
                  }
                  onPress={handleSave}
                  loading={saving}
                  disabled={mode === 'transfer' && accounts.length < 2}
                  style={{ flex: 1 }}
                />
              </View>
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 34, 0.45)',
    justifyContent: 'flex-end',
    padding: 16,
  },
  sheet: {
    borderWidth: 1,
    padding: 20,
    maxHeight: '90%',
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
  menuStack: {
    gap: 10,
  },
  formStack: {
    gap: 10,
  },
  input: {
    borderWidth: 1,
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
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  rowActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
});
