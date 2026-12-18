import * as DocumentPicker from 'expo-document-picker';
import * as Speech from 'expo-speech';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AnimatedProgressBar,
  Card,
  PrimaryButton,
  StateBanner,
  triggerCalmHaptic,
} from '../components/DesignPrimitives';
import { NemoCharacter } from '../components/NemoCharacter';
import { ConversationalOnboardingView } from '../components/ConversationalOnboardingView';
import { isAgentBackendConfigured } from '../services/ai/agentClient';
import { COUNTRIES, CURRENCIES, getFrequencyLabel } from '../services/globalisation/locale';
import {
  buildOnboardingReviewItems,
  getNextOnboardingStep,
  getOnboardingProgress,
  getPrevOnboardingStep,
  hasRequiredOnboardingConsent,
  ONBOARDING_STEP_META,
} from '../services/onboarding/onboardingHelpers';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import {
  CountryCode,
  CurrencyCode,
  IncomeFrequency,
  NemoState,
} from '../types/domain';
import { readPickedPdfBytes } from '../utils/fileBytes';

const CHALLENGES = [
  'Knowing what is safe to spend',
  'Irregular income',
  'Staying within category budgets',
  'Building an emergency cushion',
  'Paying down debt calmly',
];

const FREQUENCIES: IncomeFrequency[] = [
  'monthly',
  'biweekly',
  'weekly',
  'quarterly',
  'annual',
  'irregular',
];

const LITERACY_OPTIONS: Array<{
  value: 'beginner' | 'intermediate' | 'confident';
  label: string;
  hint: string;
}> = [
  { value: 'beginner', label: 'Beginner', hint: 'Plain-language guidance' },
  { value: 'intermediate', label: 'Intermediate', hint: 'Balanced detail' },
  { value: 'confident', label: 'Confident', hint: 'Concise numbers & trends' },
];

function hasWebSpeechRecognition(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const win = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
}

export function OnboardingScreen() {
  const { theme, reducedMotion } = useTheme();
  const {
    session,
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
  const [consentSaving, setConsentSaving] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);

  const stepOpacity = useRef(new Animated.Value(1)).current;
  const stepSlide = useRef(new Animated.Value(0)).current;

  const currentStep = workspace?.onboarding.currentStep ?? 'welcome';

  useEffect(() => {
    if (reducedMotion) {
      stepOpacity.setValue(1);
      stepSlide.setValue(0);
      return;
    }
    stepOpacity.setValue(0);
    stepSlide.setValue(10);
    Animated.parallel([
      Animated.timing(stepOpacity, {
        toValue: 1,
        duration: theme.motion.normal,
        useNativeDriver: true,
      }),
      Animated.timing(stepSlide, {
        toValue: 0,
        duration: theme.motion.normal,
        useNativeDriver: true,
      }),
    ]).start();
  }, [currentStep, reducedMotion, stepOpacity, stepSlide, theme.motion.normal]);

  const progress = useMemo(() => getOnboardingProgress(currentStep), [currentStep]);
  const reviewItems = useMemo(
    () => (workspace ? buildOnboardingReviewItems(workspace.onboarding.draft) : []),
    [workspace],
  );

  if (!workspace) return null;

  // Authenticated backend mode is backend-driven. The existing wizard remains
  // the local/offline compatibility surface and does not control remote flow.
  if (session?.mode === 'supabase' && isAgentBackendConfigured()) {
    return <ConversationalOnboardingView />;
  }

  const { onboarding, profile } = workspace;
  const meta = ONBOARDING_STEP_META[currentStep];
  const draft = onboarding.draft;
  const webSpeechAvailable = hasWebSpeechRecognition();

  const nemoState: NemoState = listening
    ? 'listening'
    : uploading
      ? 'thinking'
      : currentStep === 'welcome' || currentStep === 'profile_review'
        ? 'happy'
        : 'idle';

  const nextStep = getNextOnboardingStep(currentStep);
  const prevStep = getPrevOnboardingStep(currentStep);
  const consentReady = hasRequiredOnboardingConsent(profile.consent);

  const setAiContextConsent = async (enabled: boolean) => {
    setConsentError(null);
    setConsentSaving(true);
    try {
      await updateConsent({ aiContextRetrieval: enabled });
    } catch (err) {
      setConsentError(err instanceof Error ? err.message : 'Unable to save consent.');
      throw err;
    } finally {
      setConsentSaving(false);
    }
  };

  const speakPrompt = () => {
    triggerCalmHaptic('light');
    try {
      Speech.stop();
      Speech.speak(`${meta.nemoPrompt} ${meta.nemoFollowUp}`, { rate: 0.96 });
    } catch {
      // ignore if speech unavailable
    }
  };

  const handleWebVoiceAssist = (onTranscript: (text: string) => void) => {
    setVoiceFeedback(null);
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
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
    if (!Rec) return;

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

  const currencySymbol = CURRENCIES[draft.currency]?.symbol ?? draft.currency;

  const userSummaryBubble = (() => {
    switch (currentStep) {
      case 'personal_details':
        if (!draft.preferredName.trim()) return null;
        return `Call me ${draft.preferredName.trim()} · ${COUNTRIES[draft.country].name} (${draft.currency})`;
      case 'employment_income':
        if (!draft.monthlyIncomeEstimate.trim()) return null;
        return `${draft.employmentType} · ${currencySymbol}${draft.monthlyIncomeEstimate.trim()} (${getFrequencyLabel(draft.incomeFrequency, draft.country)})`;
      case 'regular_expenses':
        if (!draft.fixedRentOrHousing.trim() && !draft.fixedUtilitiesAndBills.trim()) return null;
        return `Housing ${currencySymbol}${draft.fixedRentOrHousing.trim() || '0'} · Bills ${currencySymbol}${draft.fixedUtilitiesAndBills.trim() || '0'}`;
      case 'savings_debts':
        if (
          !draft.existingSavingsBalance.trim() &&
          !draft.existingDebtTotal.trim() &&
          !draft.monthlyDebtPayment.trim()
        ) {
          return null;
        }
        return `Savings ${currencySymbol}${draft.existingSavingsBalance.trim() || '0'} · Monthly debt ${currencySymbol}${draft.monthlyDebtPayment.trim() || '0'}`;
      case 'goals_challenges':
        if (!draft.primaryGoalTitle.trim() && draft.challenges.length === 0) return null;
        return draft.primaryGoalTitle.trim()
          ? `Goal: ${draft.primaryGoalTitle.trim()}${draft.primaryGoalTarget.trim() ? ` (${currencySymbol}${draft.primaryGoalTarget.trim()})` : ''}`
          : `${draft.challenges.length} challenge(s) selected`;
      default:
        return null;
    }
  })();

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Top Progress Bar */}
      <View style={styles.progressHeader}>
        <Text style={theme.typography.label}>
          {progress.stepLabel} · {meta.title.toUpperCase()}
        </Text>
        <Pressable
          onPress={() => {
            triggerCalmHaptic('light');
            finishOnboarding(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Explore dashboard with incomplete setup"
        >
          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
            Skip to Dashboard →
          </Text>
        </Pressable>
      </View>

      <AnimatedProgressBar
        pct={progress.progressFraction * 100}
        color={theme.colors.primary}
        height={6}
      />

      {/* Nemo Larger Presentation */}
      <View style={styles.characterHeader}>
        <NemoCharacter state={nemoState} presentation="onboarding" />
      </View>

      {/* Conversational Voice & Save Toolbar */}
      <View style={styles.voiceToolbar}>
        <View style={styles.voiceLeft}>
          <Pressable
            onPress={speakPrompt}
            accessibilityRole="button"
            accessibilityLabel="Read Nemo question aloud"
            style={[
              styles.voicePill,
              { borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
            ]}
          >
            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
              🔊 Read aloud
            </Text>
          </Pressable>
          <View
            style={[
              styles.voiceSlotBadge,
              { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaceElevated },
            ]}
          >
            <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
              {webSpeechAvailable ? '🎙️ Web voice ready' : '⌨️ Keyboard dictation'}
            </Text>
          </View>
        </View>
        {onboarding.lastSavedAt ? (
          <Text style={theme.typography.caption}>Saved</Text>
        ) : null}
      </View>

      {voiceFeedback ? (
        <StateBanner kind="attention" title="Voice input" message={voiceFeedback} />
      ) : null}

      {/* Conversational Thread */}
      <Animated.View
        style={[
          styles.thread,
          {
            opacity: stepOpacity,
            transform: [{ translateY: stepSlide }],
          },
        ]}
      >
        {/* Nemo Question Bubble */}
        <View
          style={[
            styles.nemoBubble,
            {
              backgroundColor: theme.colors.primaryTint,
              borderColor: theme.colors.heroBorder,
              borderRadius: theme.radius.cardLarge,
            },
          ]}
        >
          <Text style={[theme.typography.label, { color: theme.colors.primary }]}>NEMO</Text>
          <Text style={[theme.typography.bodyMedium, { color: theme.colors.textPrimary }]}>
            {meta.nemoPrompt}
          </Text>
          <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
            {meta.nemoFollowUp}
          </Text>
        </View>

        {/* User Answer Echo Bubble */}
        {userSummaryBubble ? (
          <View
            style={[
              styles.userBubble,
              {
                backgroundColor: theme.colors.primary,
                borderRadius: theme.radius.card,
              },
            ]}
          >
            <Text style={[theme.typography.caption, { color: theme.colors.primaryText, fontWeight: '600' }]}>
              {userSummaryBubble}
            </Text>
          </View>
        ) : null}

        {/* Interactive Step Response Card */}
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
                <Text style={theme.typography.caption}>Review on the next step</Text>
              </View>

              <View style={[styles.consentRow, { borderColor: theme.colors.border, borderBottomWidth: 0 }]}>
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

              {!consentReady ? (
                <StateBanner
                  kind="attention"
                  title="Consent paused"
                  message="Financial data processing is off. You can enable it above or skip straight to explore the dashboard."
                />
              ) : null}
            </View>
          ) : null}

          {currentStep === 'financial_context_consent' ? (
            <View style={styles.stack}>
              <Text style={theme.typography.h2}>Let Nemo understand your finances</Text>
              <Text style={theme.typography.body}>
                Nemo can provide more useful financial insights when it understands your financial situation.
              </Text>
              <Text style={theme.typography.bodyMedium}>With your permission, Nemo can securely access your:</Text>
              <View style={styles.stack}>
                {[
                  'Financial accounts and balances.',
                  'Income and expenses.',
                  'Budgets and spending activity.',
                  'Savings goals and contributions.',
                ].map((item) => (
                  <Text key={item} style={theme.typography.body}>• {item}</Text>
                ))}
              </View>
              <Text style={theme.typography.bodyMedium}>You remain in control:</Text>
              <View style={styles.stack}>
                <Text style={theme.typography.body}>• Access is limited to your authenticated account.</Text>
                <Text style={theme.typography.body}>• You can withdraw permission at any time.</Text>
                <Text style={theme.typography.body}>• Nemo never executes a financial action without your explicit approval.</Text>
              </View>
              {profile.consent.aiContextRetrieval ? (
                <StateBanner
                  kind="success"
                  title="Financial intelligence enabled"
                  message="Nemo can use your authorized financial context. Transaction approval remains separate."
                />
              ) : null}
              {consentError ? (
                <StateBanner kind="error" title="Consent was not saved" message={consentError} />
              ) : null}
            </View>
          ) : null}

          {currentStep === 'personal_details' ? (
            <View style={styles.stack}>
              <View style={styles.labelRow}>
                <Text style={theme.typography.label}>PREFERRED NAME</Text>
                {webSpeechAvailable ? (
                  <Pressable
                    onPress={() => handleWebVoiceAssist((t) => updateOnboardingDraft({ preferredName: t }))}
                  >
                    <Text style={[theme.typography.caption, { color: theme.colors.primary }]}>
                      🎙️ Speak
                    </Text>
                  </Pressable>
                ) : null}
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
                      onPress={() => {
                        triggerCalmHaptic('light');
                        updateOnboardingDraft({ country: code });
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
                          {
                            color: active ? theme.colors.primary : theme.colors.textSecondary,
                            fontWeight: active ? '700' : '400',
                          },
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
                      onPress={() => {
                        triggerCalmHaptic('light');
                        updateOnboardingDraft({ currency: cur });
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
                          {
                            color: active ? theme.colors.primary : theme.colors.textSecondary,
                            fontWeight: active ? '700' : '400',
                          },
                        ]}
                      >
                        {CURRENCIES[cur].symbol} {cur}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={theme.typography.label}>FINANCIAL COMFORT LEVEL</Text>
              <View style={{ gap: 8 }}>
                {LITERACY_OPTIONS.map((opt) => {
                  const active = draft.literacyLevel === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => {
                        triggerCalmHaptic('light');
                        updateOnboardingDraft({ literacyLevel: opt.value });
                      }}
                      style={[
                        styles.optionCard,
                        {
                          backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                          borderColor: active ? theme.colors.primary : theme.colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          theme.typography.bodyMedium,
                          { color: active ? theme.colors.primary : theme.colors.textPrimary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                      <Text style={theme.typography.caption}>{opt.hint}</Text>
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
                        onPress={() => {
                          triggerCalmHaptic('light');
                          updateOnboardingDraft({ employmentType: type });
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
                            {
                              color: active ? theme.colors.primary : theme.colors.textSecondary,
                              fontWeight: active ? '700' : '400',
                            },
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
                {webSpeechAvailable ? (
                  <Pressable
                    onPress={() =>
                      handleWebVoiceAssist((t) => {
                        const num = t.replace(/[^0-9.]/g, '');
                        if (num) updateOnboardingDraft({ monthlyIncomeEstimate: num });
                      })
                    }
                  >
                    <Text style={[theme.typography.caption, { color: theme.colors.primary }]}>
                      🎙️ Speak
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              <View
                style={[
                  styles.numericWrap,
                  {
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              >
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.textSecondary }]}>
                  {currencySymbol}
                </Text>
                <TextInput
                  value={draft.monthlyIncomeEstimate}
                  onChangeText={(monthlyIncomeEstimate) => updateOnboardingDraft({ monthlyIncomeEstimate })}
                  keyboardType="decimal-pad"
                  placeholder="e.g. 75000"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.numericInner, theme.typography.numeric, { color: theme.colors.textPrimary }]}
                />
              </View>

              <Text style={theme.typography.label}>PAYMENT FREQUENCY</Text>
              <View style={styles.chipWrap}>
                {FREQUENCIES.map((freq) => {
                  const active = draft.incomeFrequency === freq;
                  return (
                    <Pressable
                      key={freq}
                      onPress={() => {
                        triggerCalmHaptic('light');
                        updateOnboardingDraft({ incomeFrequency: freq });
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
                          {
                            color: active ? theme.colors.primary : theme.colors.textSecondary,
                            fontWeight: active ? '700' : '400',
                          },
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
              <View
                style={[
                  styles.numericWrap,
                  {
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              >
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.textSecondary }]}>
                  {currencySymbol}
                </Text>
                <TextInput
                  value={draft.fixedRentOrHousing}
                  onChangeText={(fixedRentOrHousing) => updateOnboardingDraft({ fixedRentOrHousing })}
                  keyboardType="decimal-pad"
                  placeholder="Optional (e.g. 22000)"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.numericInner, theme.typography.numeric, { color: theme.colors.textPrimary }]}
                />
              </View>

              <Text style={theme.typography.label}>UTILITIES, INTERNET & PHONE ({draft.currency})</Text>
              <View
                style={[
                  styles.numericWrap,
                  {
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              >
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.textSecondary }]}>
                  {currencySymbol}
                </Text>
                <TextInput
                  value={draft.fixedUtilitiesAndBills}
                  onChangeText={(fixedUtilitiesAndBills) => updateOnboardingDraft({ fixedUtilitiesAndBills })}
                  keyboardType="decimal-pad"
                  placeholder="Optional (e.g. 4500)"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.numericInner, theme.typography.numeric, { color: theme.colors.textPrimary }]}
                />
              </View>
            </View>
          ) : null}

          {currentStep === 'savings_debts' ? (
            <View style={styles.stack}>
              <Text style={theme.typography.label}>CURRENT BANK / SAVINGS BALANCE ({draft.currency})</Text>
              <View
                style={[
                  styles.numericWrap,
                  {
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              >
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.textSecondary }]}>
                  {currencySymbol}
                </Text>
                <TextInput
                  value={draft.existingSavingsBalance}
                  onChangeText={(existingSavingsBalance) => updateOnboardingDraft({ existingSavingsBalance })}
                  keyboardType="decimal-pad"
                  placeholder="Optional — kept separate from cashflow"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.numericInner, theme.typography.numeric, { color: theme.colors.textPrimary }]}
                />
              </View>

              <Text style={theme.typography.label}>TOTAL EXISTING DEBT / LOANS ({draft.currency})</Text>
              <View
                style={[
                  styles.numericWrap,
                  {
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              >
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.textSecondary }]}>
                  {currencySymbol}
                </Text>
                <TextInput
                  value={draft.existingDebtTotal}
                  onChangeText={(existingDebtTotal) => updateOnboardingDraft({ existingDebtTotal })}
                  keyboardType="decimal-pad"
                  placeholder="Optional (e.g. 0)"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.numericInner, theme.typography.numeric, { color: theme.colors.textPrimary }]}
                />
              </View>

              <Text style={theme.typography.label}>MONTHLY EMI / DEBT PAYMENT ({draft.currency})</Text>
              <View
                style={[
                  styles.numericWrap,
                  {
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              >
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.textSecondary }]}>
                  {currencySymbol}
                </Text>
                <TextInput
                  value={draft.monthlyDebtPayment}
                  onChangeText={(monthlyDebtPayment) => updateOnboardingDraft({ monthlyDebtPayment })}
                  keyboardType="decimal-pad"
                  placeholder="Optional (e.g. 8000)"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.numericInner, theme.typography.numeric, { color: theme.colors.textPrimary }]}
                />
              </View>
            </View>
          ) : null}

          {currentStep === 'goals_challenges' ? (
            <View style={styles.stack}>
              <View style={styles.labelRow}>
                <Text style={theme.typography.label}>PRIMARY SAVINGS GOAL</Text>
                {webSpeechAvailable ? (
                  <Pressable
                    onPress={() => handleWebVoiceAssist((t) => updateOnboardingDraft({ primaryGoalTitle: t }))}
                  >
                    <Text style={[theme.typography.caption, { color: theme.colors.primary }]}>
                      🎙️ Speak
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              <TextInput
                value={draft.primaryGoalTitle}
                onChangeText={(primaryGoalTitle) => updateOnboardingDraft({ primaryGoalTitle })}
                placeholder="e.g. 3-month Emergency Fund"
                placeholderTextColor={theme.colors.textMuted}
                style={inputStyle}
              />

              <Text style={theme.typography.label}>GOAL TARGET AMOUNT ({draft.currency})</Text>
              <View
                style={[
                  styles.numericWrap,
                  {
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              >
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.textSecondary }]}>
                  {currencySymbol}
                </Text>
                <TextInput
                  value={draft.primaryGoalTarget}
                  onChangeText={(primaryGoalTarget) => updateOnboardingDraft({ primaryGoalTarget })}
                  keyboardType="decimal-pad"
                  placeholder="e.g. 150000"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.numericInner, theme.typography.numeric, { color: theme.colors.textPrimary }]}
                />
              </View>

              <Text style={theme.typography.label}>WHAT CHALLENGES YOU MOST?</Text>
              <View style={styles.chipWrap}>
                {CHALLENGES.map((item) => {
                  const active = draft.challenges.includes(item);
                  return (
                    <Pressable
                      key={item}
                      onPress={() => {
                        triggerCalmHaptic('light');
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
                          {
                            color: active ? theme.colors.primary : theme.colors.textSecondary,
                            fontWeight: active ? '700' : '400',
                          },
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
              <Text style={theme.typography.body}>{COUNTRIES[draft.country].integrationsHint}</Text>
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
              <Text style={theme.typography.h3}>Tap any answer card to edit before entering Nemo</Text>

              {reviewItems.map((row) => (
                <Pressable
                  key={row.key}
                  onPress={() => {
                    triggerCalmHaptic('light');
                    goToOnboardingStep(row.step);
                  }}
                  style={[styles.reviewRow, { borderColor: theme.colors.border }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={theme.typography.label}>{row.label.toUpperCase()}</Text>
                    <Text
                      style={[
                        theme.typography.bodyMedium,
                        {
                          marginTop: 2,
                          color: row.isSkipped
                            ? theme.colors.textSecondary
                            : theme.colors.textPrimary,
                        },
                      ]}
                    >
                      {row.value}
                    </Text>
                  </View>
                  <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                    Edit
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </Card>

        {/* Why We Ask */}
        <Card tone="elevated" style={styles.whyCard}>
          <Text style={[theme.typography.label, { color: theme.colors.primary }]}>WHY WE ASK</Text>
          <Text style={[theme.typography.caption, { marginTop: 4 }]}>{meta.whyWeAsk}</Text>
        </Card>
      </Animated.View>

      {/* Navigation Buttons */}
      <View style={styles.navActions}>
        {progress.stepIndex > 0 ? (
          <PrimaryButton
            title="Back"
            variant="ghost"
            onPress={() => {
              triggerCalmHaptic('light');
              goToOnboardingStep(prevStep);
            }}
            style={{ flex: 1 }}
          />
        ) : null}

        {meta.optional && currentStep !== 'profile_review' && currentStep !== 'financial_context_consent' ? (
          <PrimaryButton
            title="Skip"
            variant="secondary"
            onPress={() => {
              triggerCalmHaptic('light');
              markOnboardingStep(currentStep, 'skipped', nextStep);
            }}
            style={{ flex: 1 }}
          />
        ) : null}

        {currentStep === 'financial_context_consent' ? (
          <>
            <PrimaryButton
              title="Continue without enabling"
              variant="secondary"
              onPress={() => {
                triggerCalmHaptic('light');
                markOnboardingStep(currentStep, 'skipped', nextStep);
              }}
              style={{ flex: 1 }}
            />
            <PrimaryButton
              title={consentSaving ? 'Saving permission...' : 'Enable Nemo’s financial intelligence'}
              loading={consentSaving}
              onPress={() => {
                triggerCalmHaptic('light');
                void setAiContextConsent(true).then(() =>
                  markOnboardingStep(currentStep, 'completed', nextStep),
                ).catch(() => undefined);
              }}
              style={{ flex: 1.4 }}
            />
          </>
        ) : currentStep !== 'profile_review' ? (
          <PrimaryButton
            title={currentStep === 'welcome' ? 'Start Setup' : 'Save & Continue'}
            onPress={() => {
              triggerCalmHaptic('light');
              markOnboardingStep(currentStep, 'completed', nextStep);
            }}
            style={{ flex: 1.4 }}
          />
        ) : (
          <PrimaryButton
            title="Enter Nemo Dashboard"
            onPress={() => {
              triggerCalmHaptic('success');
              finishOnboarding(false);
            }}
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
    gap: 12,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  characterHeader: {
    alignItems: 'center',
  },
  voiceToolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  voiceLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  voicePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  voiceSlotBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  thread: {
    gap: 12,
  },
  nemoBubble: {
    borderWidth: 1,
    padding: 14,
    gap: 4,
  },
  userBubble: {
    alignSelf: 'flex-end',
    paddingHorizontal: 14,
    paddingVertical: 8,
    maxWidth: '88%',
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
  numericWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 14,
    gap: 8,
  },
  numericInner: {
    flex: 1,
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
  optionCard: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 2,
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
