import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Card, PrimaryButton, StateBanner, triggerCalmHaptic } from '../components/DesignPrimitives';
import { NemoCharacter } from '../components/NemoCharacter';
import { COUNTRIES, CURRENCIES } from '../services/globalisation/locale';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import { CountryCode, CurrencyCode } from '../types/domain';

export function ProfileScreen() {
  const { theme, isDark } = useTheme();
  const {
    workspace,
    session,
    isSupabaseMode,
    updateProfile,
    updateConsent,
    reopenOnboarding,
    signOut,
  } = useNemoStore();

  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [periodStartStr, setPeriodStartStr] = useState(
    String(workspace?.profile.financialPeriodStartDay ?? 1),
  );
  const [savingsTargetStr, setSavingsTargetStr] = useState(
    String(workspace?.profile.monthlySavingsTarget ?? 0),
  );
  const [debtPaymentStr, setDebtPaymentStr] = useState(
    String(workspace?.profile.monthlyDebtPayment ?? 0),
  );
  const [consentSaving, setConsentSaving] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);

  if (!workspace) return null;
  const { profile } = workspace;

  const saveNumericSettings = async () => {
    const startDay = Math.max(1, Math.min(28, Math.floor(Number(periodStartStr) || 1)));
    const savingsTarget = Math.max(0, Number(savingsTargetStr) || 0);
    const debtPayment = Math.max(0, Number(debtPaymentStr) || 0);
    await updateProfile({
      financialPeriodStartDay: startDay,
      monthlySavingsTarget: savingsTarget,
      monthlyDebtPayment: debtPayment,
    });
    setPeriodStartStr(String(startDay));
    setSavedToast('Financial period and commitments updated.');
    triggerCalmHaptic('success');
  };

  const handleConsentChange = async (patch: Parameters<typeof updateConsent>[0]) => {
    setConsentError(null);
    setConsentSaving(true);
    try {
      await updateConsent(patch);
    } catch (err) {
      setConsentError(err instanceof Error ? err.message : 'Unable to save consent.');
    } finally {
      setConsentSaving(false);
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={theme.typography.h1}>Profile</Text>
          <Text style={theme.typography.caption}>
            Settings, globalisation, privacy consent & preferences
          </Text>
        </View>
        <NemoCharacter state="idle" presentation="compact" />
      </View>

      {savedToast ? (
        <StateBanner
          kind="success"
          title="Saved"
          message={savedToast}
          actionLabel="Dismiss"
          onAction={() => setSavedToast(null)}
        />
      ) : null}

      {/* Account Management */}
      <Card style={{ gap: 8 }}>
        <Text style={theme.typography.h3}>Account</Text>
        <Text style={theme.typography.bodyMedium}>{profile.preferredName || profile.fullName}</Text>
        <Text style={theme.typography.caption}>
          {session?.email} · {isSupabaseMode ? 'Supabase Cloud Sync (RLS Isolated)' : 'Local Device Workspace'}
        </Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
          <PrimaryButton
            title="Edit Onboarding"
            variant="secondary"
            onPress={reopenOnboarding}
            style={{ flex: 1 }}
          />
          <PrimaryButton
            title="Sign Out"
            variant="danger"
            onPress={signOut}
            style={{ flex: 1 }}
          />
        </View>
      </Card>

      {/* Globalisation & Financial Period */}
      <Card style={{ gap: 10 }}>
        <Text style={theme.typography.h3}>Globalisation & Financial Period</Text>
        <Text style={theme.typography.label}>COUNTRY / MARKET</Text>
        <View style={styles.chipWrap}>
          {(Object.keys(COUNTRIES) as CountryCode[]).map((code) => {
            const active = profile.country === code;
            return (
              <Pressable
                key={code}
                onPress={() => updateProfile({ country: code })}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                    borderColor: active ? theme.colors.primary : theme.colors.border,
                  },
                ]}
              >
                <Text style={theme.typography.caption}>{COUNTRIES[code].name}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={theme.typography.label}>CURRENCY</Text>
        <View style={styles.chipWrap}>
          {(Object.keys(CURRENCIES) as CurrencyCode[]).map((cur) => {
            const active = profile.currency === cur;
            return (
              <Pressable
                key={cur}
                onPress={() => updateProfile({ currency: cur })}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                    borderColor: active ? theme.colors.primary : theme.colors.border,
                  },
                ]}
              >
                <Text style={theme.typography.caption}>
                  {CURRENCIES[cur].symbol} {cur}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={theme.typography.label}>CYCLE START DAY (1–28)</Text>
        <TextInput
          value={periodStartStr}
          onChangeText={setPeriodStartStr}
          keyboardType="number-pad"
          style={[styles.input, theme.typography.numeric, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
        />

        <Text style={theme.typography.label}>MONTHLY SAVINGS TARGET ({profile.currency})</Text>
        <TextInput
          value={savingsTargetStr}
          onChangeText={setSavingsTargetStr}
          keyboardType="decimal-pad"
          style={[styles.input, theme.typography.numeric, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
        />

        <Text style={theme.typography.label}>MONTHLY DEBT OBLIGATION ({profile.currency})</Text>
        <TextInput
          value={debtPaymentStr}
          onChangeText={setDebtPaymentStr}
          keyboardType="decimal-pad"
          style={[styles.input, theme.typography.numeric, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]}
        />

        <PrimaryButton title="Save Period & Targets" onPress={saveNumericSettings} />
      </Card>

      {/* Privacy & Consent */}
      <Card style={{ gap: 8 }}>
        <Text style={theme.typography.h3}>Privacy & Data Consent</Text>
        {consentError ? (
          <StateBanner
            kind="error"
            title="Consent was not saved"
            message={consentError}
          />
        ) : null}
        <View style={[styles.switchRow, { borderBottomColor: theme.colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={theme.typography.bodyMedium}>Financial data processing</Text>
            <Text style={theme.typography.caption}>Compute budgets & Available-to-Spend</Text>
          </View>
          <Switch
            value={profile.consent.financialDataProcessing}
            onValueChange={(v) => void handleConsentChange({ financialDataProcessing: v })}
            disabled={consentSaving}
            trackColor={{ true: theme.colors.primary }}
          />
        </View>
        <View style={[styles.switchRow, { borderBottomColor: theme.colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={theme.typography.bodyMedium}>AI context retrieval</Text>
            <Text style={theme.typography.caption}>Allow Nemo to answer using your live records</Text>
          </View>
          <Switch
            value={profile.consent.aiContextRetrieval}
            onValueChange={(v) => void handleConsentChange({ aiContextRetrieval: v })}
            disabled={consentSaving}
            trackColor={{ true: theme.colors.primary }}
          />
        </View>
        <View style={[styles.switchRow, { borderBottomColor: theme.colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={theme.typography.bodyMedium}>PDF bank statement parsing</Text>
            <Text style={theme.typography.caption}>Extract rows for manual review</Text>
          </View>
          <Switch
            value={profile.consent.statementParsing}
            onValueChange={(v) => void handleConsentChange({ statementParsing: v })}
            disabled={consentSaving}
            trackColor={{ true: theme.colors.primary }}
          />
        </View>
      </Card>

      {/* Appearance & Motion Accessibility */}
      <Card style={{ gap: 8 }}>
        <Text style={theme.typography.h3}>Appearance & Accessibility</Text>
        <View style={[styles.switchRow, { borderBottomColor: theme.colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={theme.typography.bodyMedium}>Dark theme preview</Text>
            <Text style={theme.typography.caption}>Tokenized dark palette without component redesign</Text>
          </View>
          <Switch
            value={isDark}
            onValueChange={(v) => updateProfile({ themePreference: v ? 'dark' : 'light' })}
            trackColor={{ true: theme.colors.primary }}
          />
        </View>
        <View style={[styles.switchRow, { borderBottomColor: 'transparent' }]}>
          <View style={{ flex: 1 }}>
            <Text style={theme.typography.bodyMedium}>Reduced motion</Text>
            <Text style={theme.typography.caption}>Disables character & number animations</Text>
          </View>
          <Switch
            value={profile.reducedMotionOverride}
            onValueChange={(v) => updateProfile({ reducedMotionOverride: v })}
            trackColor={{ true: theme.colors.primary }}
          />
        </View>
      </Card>

      {/* Notifications */}
      <Card style={{ gap: 8 }}>
        <Text style={theme.typography.h3}>Notification Preferences</Text>
        {(
          [
            ['budgetWarnings', 'Budget threshold warnings'],
            ['billReminders', 'Upcoming bill reminders'],
            ['goalMilestones', 'Savings goal celebrations'],
            ['weeklyCalmSummary', 'Weekly calm summary'],
          ] as const
        ).map(([key, label]) => (
          <View key={key} style={[styles.switchRow, { borderBottomColor: theme.colors.border }]}>
            <Text style={[theme.typography.bodyMedium, { flex: 1 }]}>{label}</Text>
            <Switch
              value={profile.notifications[key]}
              onValueChange={(v) =>
                updateProfile({
                  notifications: { ...profile.notifications, [key]: v },
                })
              }
              trackColor={{ true: theme.colors.primary }}
            />
          </View>
        ))}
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
    gap: 10,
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
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
});
