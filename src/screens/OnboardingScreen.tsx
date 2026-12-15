import * as DocumentPicker from 'expo-document-picker';
import * as Speech from 'expo-speech';
import React, { useState } from 'react';
import {
  Platform,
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
import { COUNTRIES, CURRENCIES, getFrequencyLabel } from '../services/globalisation/locale';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import {
  CountryCode,
  CurrencyCode,
  IncomeFrequency,
  NemoState,
  OnboardingStepKey,
} from '../types/domain';
import { readPickedPdfBytes } from '../utils/fileBytes';

const STEP_ORDER: OnboardingStepKey[] = [
  'welcome',
  'personal_details',
  'employment_income',
  'regular_expenses',
  'savings_debts',
  'goals_challenges',
  'statement_upload',
  'profile_review',
];

const STEP_META: Record<
  OnboardingStepKey,
  { title: string; nemoPrompt: string; whyWeAsk: string; optional: boolean }
> = {
  welcome: {
    title: 'Welcome to Nemo',
    nemoPrompt:
      "I'm Nemo, your calm financial companion. We can set this up in small steps, skip anything optional, and pause anytime.",
    whyWeAsk:
      'Before storing or analysing your numbers, Nemo asks for your explicit permission so you stay in full control of your financial data.',
    optional: false,
  },
  personal_details: {
    title: 'Personal details',
    nemoPrompt: 'Where are you based and how comfortable do you feel with personal finance right now?',
    whyWeAsk:
      'Your country and currency tune number formatting, tax/UPI categories, and how plainly Nemo explains concepts.',
    optional: false,
  },
  employment_income: {
    title: 'Employment & income',
    nemoPrompt: 'Tell me roughly what comes in and how often you get paid.',
    whyWeAsk:
      'Your recurring income anchors Available-to-Spend so Nemo never guesses what you can safely spend.',
    optional: true,
  },
  regular_expenses: {
    title: 'Regular expenses',
    nemoPrompt: 'What are your steady monthly commitments like rent and utilities?',
    whyWeAsk:
      'Setting aside predictable bills early keeps your day-to-day spending estimate realistic and calm.',
    optional: true,
  },
  savings_debts: {
    title: 'Savings & debts',
    nemoPrompt: 'Share any existing savings cushion or monthly debt obligations you want Nemo to factor in.',
    whyWeAsk:
      'Debt repayments reduce true disposable cashflow, while existing savings help calibrate realistic goals.',
    optional: true,
  },
  goals_challenges: {
    title: 'Financial goals & challenges',
    nemoPrompt: 'What would make money feel calmer over the next few months?',
    whyWeAsk:
      'Knowing your top goal and stress points lets Nemo prioritise relevant nudges instead of noisy alerts.',
    optional: true,
  },
  statement_upload: {
    title: 'Optional bank statement',
    nemoPrompt: 'Want a head start? Upload a PDF bank statement — you will review every row before anything saves.',
    whyWeAsk:
      'Importing past transactions avoids manual entry while keeping every extracted item marked as unverified until you approve it.',
    optional: true,
  },
  profile_review: {
    title: 'Financial profile review',
    nemoPrompt: "Here's what we captured together. Tap any section to edit, or head straight to your dashboard.",
    whyWeAsk:
      'Reviewing your inputs confirms that your dashboard starts with transparent, user-verified assumptions.',
    optional: false,
  },
};

const CHALLENGES = [
  'Knowing what is safe to spend',
  'Irregular income',
  'Staying within category budgets',
  'Building an emergency cushion',
  'Paying down debt calmly',
];

const FREQUENCIES: IncomeFrequency[] = ['monthly', 'biweekly', 'weekly', 'quarterly', 'annual', 'irregular'];

export function OnboardingScreen() {
  const { theme } = useTheme();
  const {
    workspace,
    updateOnboardingDraft,
    markOnboardingStep,
    goToOnboardingStep,
    finishOnboarding,
    updateConsent,
    processStatementFile,
  } = useNemoStore();

  const [listening, setListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  if (!workspace) return null;

  const { onboarding, profile } = workspace;
  const currentStep = onboarding.currentStep;
  const stepIndex = Math.max(0, STEP_ORDER.indexOf(currentStep));
  const meta = STEP_META[currentStep];
  const draft = onboarding.draft;

  const nemoState: NemoState = listening
    ? 'listening'
    : currentStep === 'profile_review'
      ? 'celebrating'
      : currentStep === 'welcome'
        ? 'happy'
        : 'idle';

  const nextStep = STEP_ORDER[Math.min(STEP_ORDER.length - 1, stepIndex + 1)];
  const prevStep = STEP_ORDER[Math.max(0, stepIndex - 1)];

  const speakPrompt = () => {
    try {
      Speech.stop();
      Speech.speak(meta.nemoPrompt, { rate: 0.96 });
    } catch {
      // ignore if speech unavailable
    }
  };

  const handleVoiceAssist = (onTranscript: (text: string) => void) => {
    setVoiceFeedback(null);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const win = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          start: () => void;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          start: () => void;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
        };
      };
      const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (Rec) {
        const rec = new Rec();
        rec.lang = profile.locale || 'en-IN';
        setListening(true);
        rec.onresult = (ev) => {
          const text = ev.results?.[0]?.[0]?.transcript ?? '';
          if (text) {
            onTranscript(text);
            setVoiceFeedback(`Heard: "${text}"`);
          }
        };
        rec.onerror = () => {
          setListening(false);
          setVoiceFeedback('Could not capture voice audio — you can type directly below.');
        };
        rec.onend = () => setListening(false);
        rec.start();
        return;
      }
    }

    setListening(true);
    setTimeout(() => {
      setListening(false);
      setVoiceFeedback(
        'Voice dictation uses your device keyboard microphone on mobile (or Web Speech in supported browsers). You can type or dictate directly into any field.',
      );
    }, 650);
  };

  const handlePickStatement = async () => {
    setUploadError(null);
    setUploadStatus(null);
    if (!profile.consent.statementParsing) {
      setUploadError('Enable PDF statement parsing consent on the Welcome step (or Profile) first.');
      return;
    }

    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setUploading(true);
      const bytes = await readPickedPdfBytes(asset);
      const job = await processStatementFile(asset.name, bytes, (pct, msg) => {
        setUploadStatus(`${pct}% — ${msg}`);
      });
      if (job.stage === 'failed') {
        setUploadError(job.errorMessage ?? 'Statement processing failed.');
      } else {
        setUploadStatus(
          `Extracted ${job.candidates.length} candidate transactions into Activity → Statement Review.`,
        );
        triggerCalmHaptic('success');
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to read the selected PDF.');
    } finally {
      setUploading(false);
    }
  };

  const inputStyle = [
    styles.input,
    {
      color: theme.colors.textPrimary,
      backgroundColor: theme.colors.background,
      borderColor: theme.colors.borderStrong,
      borderRadius: theme.radius.input,
    },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Top Progress Bar */}
      <View style={styles.progressHeader}>
        <Text style={theme.typography.label}>
          STEP {stepIndex + 1} OF {STEP_ORDER.length} · {meta.title.toUpperCase()}
        </Text>
        <Pressable
          onPress={() => finishOnboarding(true)}
          accessibilityRole="button"
          accessibilityLabel="Explore dashboard with incomplete setup"
        >
          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
            Skip to Dashboard →
          </Text>
        </Pressable>
      </View>

      <View style={[styles.progressTrack, { backgroundColor: theme.colors.surfaceElevated }]}>
        <View
          style={[
            styles.progressFill,
            {
              width: `${((stepIndex + 1) / STEP_ORDER.length) * 100}%`,
              backgroundColor: theme.colors.primary,
            },
          ]}
        />
      </View>

      {/* Nemo Larger Presentation */}
      <NemoCharacter
        state={nemoState}
        presentation="onboarding"
        message={meta.nemoPrompt}
      />

      <View style={styles.voiceToolbar}>
        <Pressable
          onPress={speakPrompt}
          style={[styles.voicePill, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
        >
          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
            🔊 Read aloud
          </Text>
        </Pressable>
        {onboarding.lastSavedAt ? (
          <Text style={theme.typography.caption}>Progress saved automatically</Text>
        ) : null}
      </View>

      {voiceFeedback ? (
        <StateBanner kind="attention" title="Voice input" message={voiceFeedback} />
      ) : null}

      {/* Why we ask card */}
      <Card tone="elevated" style={styles.whyCard}>
        <Text style={[theme.typography.label, { color: theme.colors.primary }]}>
          WHY WE ASK
        </Text>
        <Text style={[theme.typography.caption, { marginTop: 4 }]}>{meta.whyWeAsk}</Text>
      </Card>

      {/* Step Content */}
      <Card style={styles.stepCard}>
        {currentStep === 'welcome' ? (
          <View style={styles.stack}>
            <Text style={theme.typography.h2}>Calm Intelligence for your money</Text>
            <Text style={theme.typography.body}>
              Nemo separates verified figures from estimates, lets you confirm every change,
              and works at your pace.
            </Text>

            <View style={[styles.consentRow, { borderColor: theme.colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={theme.typography.bodyMedium}>Financial data processing</Text>
                <Text style={theme.typography.caption}>
                  Store my entries privately to compute budgets and Available-to-Spend.
                </Text>
              </View>
              <Switch
                value={profile.consent.financialDataProcessing}
                onValueChange={(v) => updateConsent({ financialDataProcessing: v })}
                trackColor={{ true: theme.colors.primary }}
              />
            </View>

            <View style={[styles.consentRow, { borderColor: theme.colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={theme.typography.bodyMedium}>Nemo AI context retrieval</Text>
                <Text style={theme.typography.caption}>
                  Allow Nemo to reference my stored figures when answering questions.
                </Text>
              </View>
              <Switch
                value={profile.consent.aiContextRetrieval}
                onValueChange={(v) => updateConsent({ aiContextRetrieval: v })}
                trackColor={{ true: theme.colors.primary }}
              />
            </View>

            <View style={[styles.consentRow, { borderColor: theme.colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={theme.typography.bodyMedium}>PDF bank statement parsing</Text>
                <Text style={theme.typography.caption}>
                  Extract transactions from uploaded PDFs for my review before saving.
                </Text>
              </View>
              <Switch
                value={profile.consent.statementParsing}
                onValueChange={(v) => updateConsent({ statementParsing: v })}
                trackColor={{ true: theme.colors.primary }}
              />
            </View>
          </View>
        ) : null}

        {currentStep === 'personal_details' ? (
          <View style={styles.stack}>
            <View style={styles.labelRow}>
              <Text style={theme.typography.label}>PREFERRED NAME</Text>
              <Pressable onPress={() => handleVoiceAssist((t) => updateOnboardingDraft({ preferredName: t }))}>
                <Text style={[theme.typography.caption, { color: theme.colors.primary }]}>🎤 Speak</Text>
              </Pressable>
            </View>
            <TextInput
              value={draft.preferredName}
              onChangeText={(preferredName) => updateOnboardingDraft({ preferredName })}
              placeholder="e.g. Asha"
              placeholderTextColor={theme.colors.textMuted}
              style={inputStyle}
            />

            <Text style={theme.typography.label}>COUNTRY / MARKET</Text>
            <View style={styles.chipWrap}>
              {(Object.keys(COUNTRIES) as CountryCode[]).map((code) => {
                const active = draft.country === code;
                return (
                  <Pressable
                    key={code}
                    onPress={() => updateOnboardingDraft({ country: code })}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                        borderColor: active ? theme.colors.primary : theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        theme.typography.caption,
                        { color: active ? theme.colors.primary : theme.colors.textSecondary, fontWeight: active ? '700' : '400' },
                      ]}
                    >
                      {COUNTRIES[code].name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={theme.typography.label}>CURRENCY</Text>
            <View style={styles.chipWrap}>
              {(Object.keys(CURRENCIES) as CurrencyCode[]).map((cur) => {
                const active = draft.currency === cur;
                return (
                  <Pressable
                    key={cur}
                    onPress={() => updateOnboardingDraft({ currency: cur })}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                        borderColor: active ? theme.colors.primary : theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        theme.typography.caption,
                        { color: active ? theme.colors.primary : theme.colors.textSecondary, fontWeight: active ? '700' : '400' },
                      ]}
                    >
                      {CURRENCIES[cur].symbol} {cur}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={theme.typography.label}>FINANCIAL COMFORT LEVEL</Text>
            <View style={styles.chipWrap}>
              {(['beginner', 'intermediate', 'confident'] as const).map((lvl) => {
                const active = draft.literacyLevel === lvl;
                return (
                  <Pressable
                    key={lvl}
                    onPress={() => updateOnboardingDraft({ literacyLevel: lvl })}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                        borderColor: active ? theme.colors.primary : theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        theme.typography.caption,
                        { color: active ? theme.colors.primary : theme.colors.textSecondary, textTransform: 'capitalize' },
                      ]}
                    >
                      {lvl}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {currentStep === 'employment_income' ? (
          <View style={styles.stack}>
            <Text style={theme.typography.label}>EMPLOYMENT TYPE</Text>
            <View style={styles.chipWrap}>
              {['Salaried', 'Freelancer / Consultant', 'Business Owner', 'Student', 'Variable / Other'].map(
                (type) => {
                  const active = draft.employmentType === type;
                  return (
                    <Pressable
                      key={type}
                      onPress={() => updateOnboardingDraft({ employmentType: type })}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                          borderColor: active ? theme.colors.primary : theme.colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          theme.typography.caption,
                          { color: active ? theme.colors.primary : theme.colors.textSecondary },
                        ]}
                      >
                        {type}
                      </Text>
                    </Pressable>
                  );
                },
              )}
            </View>

            <View style={styles.labelRow}>
              <Text style={theme.typography.label}>TAKE-HOME INCOME ({draft.currency})</Text>
              <Pressable
                onPress={() =>
                  handleVoiceAssist((t) => {
                    const num = t.replace(/[^0-9.]/g, '');
                    if (num) updateOnboardingDraft({ monthlyIncomeEstimate: num });
                  })
                }
              >
                <Text style={[theme.typography.caption, { color: theme.colors.primary }]}>🎤 Speak</Text>
              </Pressable>
            </View>
            <TextInput
              value={draft.monthlyIncomeEstimate}
              onChangeText={(monthlyIncomeEstimate) => updateOnboardingDraft({ monthlyIncomeEstimate })}
              keyboardType="decimal-pad"
              placeholder="e.g. 75000"
              placeholderTextColor={theme.colors.textMuted}
              style={[inputStyle, theme.typography.numeric]}
            />

            <Text style={theme.typography.label}>PAYMENT FREQUENCY</Text>
            <View style={styles.chipWrap}>
              {FREQUENCIES.map((freq) => {
                const active = draft.incomeFrequency === freq;
                return (
                  <Pressable
                    key={freq}
                    onPress={() => updateOnboardingDraft({ incomeFrequency: freq })}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                        borderColor: active ? theme.colors.primary : theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        theme.typography.caption,
                        { color: active ? theme.colors.primary : theme.colors.textSecondary },
                      ]}
                    >
                      {getFrequencyLabel(freq, draft.country)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {currentStep === 'regular_expenses' ? (
          <View style={styles.stack}>
            <Text style={theme.typography.label}>MONTHLY RENT / HOUSING ({draft.currency})</Text>
            <TextInput
              value={draft.fixedRentOrHousing}
              onChangeText={(fixedRentOrHousing) => updateOnboardingDraft({ fixedRentOrHousing })}
              keyboardType="decimal-pad"
              placeholder="Optional (e.g. 22000)"
              placeholderTextColor={theme.colors.textMuted}
              style={[inputStyle, theme.typography.numeric]}
            />

            <Text style={theme.typography.label}>UTILITIES, INTERNET & PHONE ({draft.currency})</Text>
            <TextInput
              value={draft.fixedUtilitiesAndBills}
              onChangeText={(fixedUtilitiesAndBills) => updateOnboardingDraft({ fixedUtilitiesAndBills })}
              keyboardType="decimal-pad"
              placeholder="Optional (e.g. 4500)"
              placeholderTextColor={theme.colors.textMuted}
              style={[inputStyle, theme.typography.numeric]}
            />
          </View>
        ) : null}

        {currentStep === 'savings_debts' ? (
          <View style={styles.stack}>
            <Text style={theme.typography.label}>CURRENT BANK / SAVINGS BALANCE ({draft.currency})</Text>
            <TextInput
              value={draft.existingSavingsBalance}
              onChangeText={(existingSavingsBalance) => updateOnboardingDraft({ existingSavingsBalance })}
              keyboardType="decimal-pad"
              placeholder="Optional — kept separate from monthly cashflow"
              placeholderTextColor={theme.colors.textMuted}
              style={[inputStyle, theme.typography.numeric]}
            />

            <Text style={theme.typography.label}>TOTAL EXISTING DEBT / LOANS ({draft.currency})</Text>
            <TextInput
              value={draft.existingDebtTotal}
              onChangeText={(existingDebtTotal) => updateOnboardingDraft({ existingDebtTotal })}
              keyboardType="decimal-pad"
              placeholder="Optional (e.g. 0)"
              placeholderTextColor={theme.colors.textMuted}
              style={[inputStyle, theme.typography.numeric]}
            />

            <Text style={theme.typography.label}>MONTHLY EMI / DEBT PAYMENT ({draft.currency})</Text>
            <TextInput
              value={draft.monthlyDebtPayment}
              onChangeText={(monthlyDebtPayment) => updateOnboardingDraft({ monthlyDebtPayment })}
              keyboardType="decimal-pad"
              placeholder="Optional (e.g. 8000)"
              placeholderTextColor={theme.colors.textMuted}
              style={[inputStyle, theme.typography.numeric]}
            />
          </View>
        ) : null}

        {currentStep === 'goals_challenges' ? (
          <View style={styles.stack}>
            <View style={styles.labelRow}>
              <Text style={theme.typography.label}>PRIMARY SAVINGS GOAL</Text>
              <Pressable onPress={() => handleVoiceAssist((t) => updateOnboardingDraft({ primaryGoalTitle: t }))}>
                <Text style={[theme.typography.caption, { color: theme.colors.primary }]}>🎤 Speak</Text>
              </Pressable>
            </View>
            <TextInput
              value={draft.primaryGoalTitle}
              onChangeText={(primaryGoalTitle) => updateOnboardingDraft({ primaryGoalTitle })}
              placeholder="e.g. 3-month Emergency Fund"
              placeholderTextColor={theme.colors.textMuted}
              style={inputStyle}
            />

            <Text style={theme.typography.label}>GOAL TARGET AMOUNT ({draft.currency})</Text>
            <TextInput
              value={draft.primaryGoalTarget}
              onChangeText={(primaryGoalTarget) => updateOnboardingDraft({ primaryGoalTarget })}
              keyboardType="decimal-pad"
              placeholder="e.g. 150000"
              placeholderTextColor={theme.colors.textMuted}
              style={[inputStyle, theme.typography.numeric]}
            />

            <Text style={theme.typography.label}>WHAT CHALLENGES YOU MOST?</Text>
            <View style={styles.chipWrap}>
              {CHALLENGES.map((item) => {
                const active = draft.challenges.includes(item);
                return (
                  <Pressable
                    key={item}
                    onPress={() => {
                      const next = active
                        ? draft.challenges.filter((c) => c !== item)
                        : [...draft.challenges, item];
                      updateOnboardingDraft({ challenges: next });
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                        borderColor: active ? theme.colors.primary : theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        theme.typography.caption,
                        { color: active ? theme.colors.primary : theme.colors.textSecondary },
                      ]}
                    >
                      {item}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {currentStep === 'statement_upload' ? (
          <View style={styles.stack}>
            <Text style={theme.typography.body}>
              {COUNTRIES[draft.country].integrationsHint}
            </Text>
            <PrimaryButton
              title={uploading ? 'Processing PDF...' : 'Choose Bank Statement PDF'}
              onPress={handlePickStatement}
              loading={uploading}
              variant="secondary"
            />
            {uploadStatus ? (
              <StateBanner kind="success" title="Statement scanned" message={uploadStatus} />
            ) : null}
            {uploadError ? (
              <StateBanner kind="error" title="Could not read PDF" message={uploadError} />
            ) : null}
          </View>
        ) : null}

        {currentStep === 'profile_review' ? (
          <View style={styles.stack}>
            <Text style={theme.typography.h3}>Tap any item to edit before entering Nemo</Text>

            {[
              {
                label: 'Personal',
                value: `${draft.preferredName || 'Friend'} · ${COUNTRIES[draft.country].name} (${draft.currency})`,
                step: 'personal_details' as OnboardingStepKey,
              },
              {
                label: 'Income',
                value: draft.monthlyIncomeEstimate
                  ? `${draft.monthlyIncomeEstimate} ${draft.currency} (${getFrequencyLabel(draft.incomeFrequency, draft.country)})`
                  : 'Skipped for now',
                step: 'employment_income' as OnboardingStepKey,
              },
              {
                label: 'Regular bills',
                value:
                  draft.fixedRentOrHousing || draft.fixedUtilitiesAndBills
                    ? `Housing ${draft.fixedRentOrHousing || '0'} · Utilities ${draft.fixedUtilitiesAndBills || '0'} ${draft.currency}`
                    : 'Skipped for now',
                step: 'regular_expenses' as OnboardingStepKey,
              },
              {
                label: 'Savings & Debt',
                value: `Balance ${draft.existingSavingsBalance || '0'} · Monthly debt ${draft.monthlyDebtPayment || '0'} ${draft.currency}`,
                step: 'savings_debts' as OnboardingStepKey,
              },
              {
                label: 'Primary Goal',
                value: draft.primaryGoalTitle
                  ? `${draft.primaryGoalTitle} (${draft.primaryGoalTarget || '0'} ${draft.currency})`
                  : 'None set yet',
                step: 'goals_challenges' as OnboardingStepKey,
              },
            ].map((row) => (
              <Pressable
                key={row.label}
                onPress={() => goToOnboardingStep(row.step)}
                style={[styles.reviewRow, { borderColor: theme.colors.border }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={theme.typography.label}>{row.label.toUpperCase()}</Text>
                  <Text style={[theme.typography.bodyMedium, { marginTop: 2 }]}>{row.value}</Text>
                </View>
                <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                  Edit
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </Card>

      {/* Navigation Buttons */}
      <View style={styles.navActions}>
        {stepIndex > 0 ? (
          <PrimaryButton
            title="Back"
            variant="ghost"
            onPress={() => goToOnboardingStep(prevStep)}
            style={{ flex: 1 }}
          />
        ) : null}

        {meta.optional && currentStep !== 'profile_review' ? (
          <PrimaryButton
            title="Skip"
            variant="secondary"
            onPress={() => markOnboardingStep(currentStep, 'skipped', nextStep)}
            style={{ flex: 1 }}
          />
        ) : null}

        {currentStep !== 'profile_review' ? (
          <PrimaryButton
            title={currentStep === 'welcome' ? 'Start Setup' : 'Save & Continue'}
            onPress={() => markOnboardingStep(currentStep, 'completed', nextStep)}
            style={{ flex: 1.4 }}
          />
        ) : (
          <PrimaryButton
            title="Enter Nemo Dashboard"
            onPress={() => finishOnboarding(false)}
            style={{ flex: 1.5 }}
          />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 20,
    paddingBottom: 40,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  voiceToolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  voicePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  whyCard: {
    paddingVertical: 12,
  },
  stepCard: {
    gap: 12,
  },
  stack: {
    gap: 10,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  input: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  consentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  reviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  navActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
});
