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
import { PrimaryButton, StateBanner, triggerCalmHaptic } from './DesignPrimitives';
import { NemoCharacter } from './NemoCharacter';
import { COUNTRIES, getFrequencyLabel } from '../services/globalisation/locale';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import { IncomeFrequency } from '../types/domain';

type QuickMode = 'menu' | 'expense' | 'income';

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
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const {
    workspace,
    addTransaction,
    addIncomeSource,
    setActiveTab,
  } = useNemoStore();

  const [mode, setMode] = useState<QuickMode>('menu');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [frequency, setFrequency] = useState<IncomeFrequency>('monthly');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!workspace) return null;

  const countryCfg = COUNTRIES[workspace.profile.country] ?? COUNTRIES.IN;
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
      if (mode === 'expense') {
        await addTransaction({
          kind: 'expense',
          amount: parsed,
          category: chosenCat,
          description: description.trim() || chosenCat,
          occurredAt: todayIso,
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
          amount: parsed,
          category: chosenCat,
          description: description.trim() || chosenCat,
          occurredAt: todayIso,
        });
      }
      triggerCalmHaptic('success');
      resetAndClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={resetAndClose}>
      <View style={styles.backdrop}>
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
            <ScrollView contentContainerStyle={styles.formStack}>
              <Text style={theme.typography.h2}>
                {mode === 'expense' ? 'Add Expense' : 'Add Income'}
              </Text>
              {error ? <StateBanner kind="error" title="Invalid entry" message={error} /> : null}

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
                placeholder={mode === 'expense' ? 'e.g. Groceries, metro card' : 'e.g. Monthly salary'}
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
                  onPress={() => setMode('menu')}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  title={mode === 'expense' ? 'Save Expense' : 'Save Income'}
                  onPress={handleSave}
                  loading={saving}
                  style={{ flex: 1 }}
                />
              </View>
            </ScrollView>
          )}
        </View>
      </View>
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
    maxHeight: '85%',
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
