import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Card, PrimaryButton, StateBanner, triggerCalmHaptic } from './DesignPrimitives';
import { NemoCharacter } from './NemoCharacter';
import { useVoiceConversation } from '../hooks/useVoiceConversation';
import { postOnboardingTurn } from '../services/ai/agentClient';
import { canSubmitTranscript, mapVoicePhaseToNemoState } from '../services/voice/voiceHelpers';
import { generateUuid } from '../utils/uuid';
import { getSupabaseClient } from '../services/supabase/client';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import type { AgentTurnRequest, AgentTurnResponse } from '../services/ai/agentContracts';
import type { ConversationalOnboardingFieldKey } from '../services/onboarding/conversationalOnboardingContracts';

type DisplayMessage = { id: string; role: 'user' | 'nemo'; text: string };

const LABELS: Record<string, string> = {
  preferredName: 'Name', country: 'Country', currency: 'Currency', employmentType: 'Work', financialLiteracyLevel: 'Comfort with money', incomePattern: 'Income pattern', incomeFrequency: 'Pay frequency', monthlyIncomeEstimate: 'Monthly income', fixedRentOrHousing: 'Housing', fixedUtilitiesAndBills: 'Bills', existingSavingsBalance: 'Savings', existingDebtTotal: 'Debt', monthlyDebtPayment: 'Debt payment', primaryGoalTitle: 'Goal', primaryGoalTarget: 'Goal target', targetDate: 'Goal date', primaryChallenges: 'Challenge', financialHabits: 'Money habits',
};
const NUMERIC_FIELDS = new Set(['monthlyIncomeEstimate', 'fixedRentOrHousing', 'fixedUtilitiesAndBills', 'existingSavingsBalance', 'existingDebtTotal', 'monthlyDebtPayment', 'primaryGoalTarget']);
const ARRAY_FIELDS = new Set(['primaryChallenges', 'financialHabits']);

function correctionValue(field: ConversationalOnboardingFieldKey, raw: string): unknown {
  if (NUMERIC_FIELDS.has(field)) return Number(raw.replace(/,/g, '').trim());
  if (ARRAY_FIELDS.has(field)) return raw.split(',').map((item) => item.trim()).filter(Boolean);
  return raw.trim();
}

function displayValue(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ');
  return String(value ?? '');
}

function statusLabel(status: string): string {
  if (status === 'existing_persisted') return 'Already on file';
  if (status === 'user_confirmed') return 'Confirmed by you';
  if (status === 'user_provided') return 'From this conversation';
  return 'Not provided';
}

export function ConversationalOnboardingView() {
  const { theme } = useTheme();
  const { session, workspace, updateConsent, completeRemoteOnboarding, retrySupabaseSync } = useNemoStore();
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState('');
  const [response, setResponse] = useState<AgentTurnResponse | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [consentSaving, setConsentSaving] = useState(false);
  const [correctionField, setCorrectionField] = useState<ConversationalOnboardingFieldKey | null>(null);
  const [correctionValueText, setCorrectionValueText] = useState('');
  const startedFor = useRef<string | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const inFlight = useRef(false);
  const currentUserRef = useRef<string | null>(session?.userId ?? null);
  const [pendingRetry, setPendingRetry] = useState<{ text: string; action: AgentTurnRequest['action']; extra: Partial<AgentTurnRequest>; clientMessageId: string; userId: string } | null>(null);
  currentUserRef.current = session?.userId ?? null;
  const { voiceState, isRecordingActive, startRecording, stopAndTranscribe, cancelVoiceFlow, setSubmittingConfirmed, resetVoiceFlow } = useVoiceConversation({ accessToken: session?.accessToken, locale: workspace?.profile.locale, languagePref: 'auto', speechRate: 0.98 });
  const refreshSession = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return null;
    const { data, error } = await supabase.auth.refreshSession();
    if (error || !data.session?.access_token || !data.session.user?.id) return null;
    return { accessToken: data.session.access_token, userId: data.session.user.id };
  }, []);

  const addResponse = useCallback(async (next: AgentTurnResponse, userId: string) => {
    if (currentUserRef.current !== userId) return;
    setResponse(next);
    if (next.onboardingCompleted) {
      try {
        await retrySupabaseSync();
        if (currentUserRef.current === userId) await completeRemoteOnboarding();
      } catch (err) {
        if (currentUserRef.current === userId) {
          setResponse({ ...next, onboardingCompleted: false });
          setError(err instanceof Error ? `Completion sync failed: ${err.message}` : 'Completion sync failed. Please retry.');
        }
        return;
      }
    }
    setMessages((current) => [...current, { id: next.assistantMessageId ?? generateUuid(), role: 'nemo', text: next.replyText }]);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, [completeRemoteOnboarding, retrySupabaseSync]);

  const send = useCallback(async (text: string, action: AgentTurnRequest['action'] = 'turn', extra: Partial<AgentTurnRequest> = {}, retry?: { clientMessageId: string }) => {
    const clean = text.trim();
    const userId = session?.userId;
    if (!clean || !session?.accessToken || !userId || inFlight.current) return;
    inFlight.current = true; setSending(true); setError(null);
    const clientMessageId = retry?.clientMessageId ?? generateUuid();
    if (!retry) setMessages((current) => [...current, { id: clientMessageId, role: 'user', text: clean }]);
    setPendingRetry({ text: clean, action, extra, clientMessageId, userId });
    try {
      const normalizedExtra = extra.fieldCorrections
        ? { ...extra, fieldCorrections: extra.fieldCorrections.map((item) => ({ ...item, sourceMessageId: item.sourceMessageId || clientMessageId })) }
        : extra;
      const next = await postOnboardingTurn({ entryPoint: 'onboarding', threadId: 'onboarding', action, clientMessageId, message: clean, mode: 'onboarding', expectedProfileVersion: response?.profileVersion, ...normalizedExtra }, session.accessToken, { expectedUserId: userId, refreshSession });
      if (currentUserRef.current !== userId) return;
      setPendingRetry(null);
      if (next.onboardingConflict) {
        setResponse(next);
        await retrySupabaseSync();
        setError('Your profile changed elsewhere. The latest version was loaded; please review it before continuing.');
        return;
      }
      await addResponse(next, userId);
    } catch (err) { if (currentUserRef.current === userId) setError(err instanceof Error ? err.message : 'Unable to reach Nemo. Your onboarding state was not advanced.'); }
    finally { inFlight.current = false; setSending(false); }
  }, [addResponse, refreshSession, response?.profileVersion, retrySupabaseSync, session?.accessToken, session?.userId]);

  useEffect(() => {
    if (!session?.userId || !session.accessToken || startedFor.current === session.userId) return;
    startedFor.current = session.userId;
    void send('Please welcome me and continue my onboarding naturally.', 'start_onboarding');
  }, [send, session?.accessToken, session?.userId]);

  const submitVoice = async () => {
    if (!canSubmitTranscript(voiceState)) return;
    setSubmittingConfirmed(true); const text = voiceState.transcriptDraft.trim(); resetVoiceFlow(); await send(text); setSubmittingConfirmed(false);
  };

  const saveConsent = async (enabled: boolean) => {
    setConsentSaving(true); setError(null);
    try { await updateConsent({ aiContextRetrieval: enabled }); }
    catch (err) { setError(err instanceof Error ? err.message : 'Consent could not be saved.'); }
    finally { setConsentSaving(false); }
  };

  const submitCorrection = () => {
    if (!correctionField || !correctionValueText.trim()) return;
    const field = correctionField;
    const value = correctionValue(field, correctionValueText);
    setCorrectionField(null);
    setCorrectionValueText('');
    void send(`I need to correct my ${LABELS[field] ?? 'information'}.`, 'turn', { fieldCorrections: [{ field, value, sourceMessageId: '' } as never] });
  };

  if (!workspace || !session) return null;
  const activeNemoState = sending || voiceState.phase === 'transcribing' ? 'thinking' : isRecordingActive ? 'listening' : response?.nemoState ?? 'happy';
  const review = response?.onboardingReview;
  const learned = response?.onboardingDecision?.extraction.candidates ?? [];
  const question = response?.onboardingDecision?.nextQuestion;
  return <KeyboardAvoidingView style={[styles.container, { backgroundColor: theme.colors.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Card tone="elevated" style={styles.hero}><NemoCharacter state={activeNemoState} presentation="onboarding" /><Text style={[theme.typography.h2, styles.center]}>Let’s get to know your money</Text><Text style={[theme.typography.caption, styles.center]}>Share only what feels useful. You can skip anything and finish whenever you’re ready.</Text></Card>
      {messages.map((item, index) => { const previous = messages[index - 1]; const sameSpeaker = previous?.role === item.role; return <View key={item.id} accessible accessibilityLabel={`${item.role === 'user' ? 'You' : 'Nemo'}: ${item.text}`} style={[styles.messageRow, sameSpeaker ? styles.compactMessageRow : undefined, item.role === 'user' ? styles.userRow : styles.nemoRow]}><Text style={[theme.typography.caption, styles.messageLabel]}>{item.role === 'user' ? 'You' : 'Nemo'}</Text><View style={[styles.bubble, item.role === 'user' ? styles.userBubble : styles.nemoBubble, { backgroundColor: item.role === 'user' ? theme.colors.primary : theme.colors.surface, borderColor: item.role === 'user' ? theme.colors.primary : theme.colors.border }]}><Text style={[theme.typography.body, { color: item.role === 'user' ? theme.colors.primaryText : theme.colors.textPrimary }]}>{item.text}</Text></View></View>; })}
      {sending ? <View style={styles.thinkingRow} accessibilityLabel="Nemo is preparing a response"><ActivityIndicator size="small" color={theme.colors.primary} /><Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>Nemo is thinking…</Text></View> : null}
      {learned.length > 0 ? <Card style={styles.card}><Text style={theme.typography.h3}>What I heard</Text><Text style={[theme.typography.caption, styles.supportingText]}>These are the details you shared in this conversation.</Text>{learned.map((item, index) => <View key={`${item.field}-${index}`} style={styles.extractedRow}><View style={styles.valueBlock}><Text style={[theme.typography.bodyMedium, styles.row]}>{LABELS[item.field] ?? 'Information'}</Text><Text style={[theme.typography.body, styles.valueText]}>{displayValue(item.value)}</Text><Text style={theme.typography.caption}>Shared by you</Text></View><Pressable accessibilityRole="button" accessibilityLabel={`Correct ${LABELS[item.field] ?? 'information'}`} onPress={() => { setCorrectionField(item.field); setCorrectionValueText(displayValue(item.value)); }} style={styles.smallAction}><Text style={[theme.typography.caption, styles.link]}>Correct</Text></Pressable></View>)}</Card> : null}
      {review ? <Card style={styles.card}><Text style={theme.typography.h3}>Your conversation summary</Text><Text style={[theme.typography.caption, styles.supportingText]}>A lightweight summary of what Nemo understood. You can refine it later.</Text>{review.fields.filter((field) => field.value !== null).map((field) => <View key={field.field} style={styles.reviewRow}><View style={styles.valueBlock}><Text style={[theme.typography.bodyMedium, styles.row]}>{LABELS[field.field] ?? 'Information'}</Text><Text style={[theme.typography.body, styles.valueText]}>{displayValue(field.value)}</Text></View><Text style={[theme.typography.caption, styles.statusText]}>{statusLabel(field.status)}</Text></View>)}</Card> : null}
      {review?.pendingClarifications.length ? <Card tone="amber" style={styles.card}><Text style={theme.typography.h3}>One detail needs clarification</Text><Text style={theme.typography.body}>{review.pendingClarifications[0].message}</Text><Text style={theme.typography.caption}>Nemo will keep this detail uncertain until you clarify it.</Text></Card> : null}
      {question && !response?.onboardingCompleted ? <View style={styles.inlineActions}><Pressable accessibilityRole="button" accessibilityLabel="Skip this topic" onPress={() => void send('I would like to skip this topic for now.', 'turn', question.field ? { onboardingSkipFields: [question.field] } : {})} disabled={sending} style={styles.touchAction}><Text style={[theme.typography.caption, styles.link]}>Skip this topic</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Confirm what I shared" onPress={() => void send('I confirm what you understood.', 'turn', { onboardingConfirmFields: learned.map((item) => item.field) })} disabled={sending || learned.length === 0} style={styles.touchAction}><Text style={[theme.typography.caption, styles.link]}>Confirm what I shared</Text></Pressable></View> : null}
      {response?.requiresExplicitConsentAction || workspace.profile.consent.aiContextRetrieval ? <Card tone={workspace.profile.consent.aiContextRetrieval ? 'mint' : 'amber'} style={styles.card}><Text style={theme.typography.h3}>Financial context is optional</Text><Text style={theme.typography.body}>{workspace.profile.consent.aiContextRetrieval ? 'Financial intelligence is enabled for your authorized account.' : 'You can let Nemo use your authorized financial context for more useful insights. This is separate from approving financial actions.'}</Text>{!workspace.profile.consent.aiContextRetrieval ? <View style={styles.actions}><PrimaryButton title={consentSaving ? 'Saving...' : 'Enable financial intelligence'} onPress={() => void saveConsent(true)} loading={consentSaving} /><Pressable accessibilityRole="button" accessibilityLabel="Continue without enabling financial intelligence" onPress={() => void saveConsent(false)} disabled={consentSaving} style={styles.touchAction}><Text style={[theme.typography.caption, styles.link]}>Continue without enabling</Text></Pressable></View> : null}</Card> : null}
      {error ? <StateBanner kind="error" title="Onboarding unavailable" message={error} /> : null}
      {pendingRetry && !sending && pendingRetry.userId === session.userId ? <Pressable onPress={() => void send(pendingRetry.text, pendingRetry.action, pendingRetry.extra, { clientMessageId: pendingRetry.clientMessageId })}><Text style={[theme.typography.caption, styles.link]}>Retry this message</Text></Pressable> : null}
      {voiceState.phase === 'reviewing' ? <Card style={styles.card}><Text style={theme.typography.h3}>Review your transcript</Text><Text style={theme.typography.body}>{voiceState.transcriptDraft}</Text><View style={styles.actions}><PrimaryButton title="Send transcript" onPress={() => void submitVoice()} /><Pressable onPress={cancelVoiceFlow}><Text style={[theme.typography.caption, styles.link]}>Cancel</Text></Pressable></View></Card> : null}
      {correctionField ? <Card style={styles.card}><Text style={theme.typography.h3}>Correct {LABELS[correctionField] ?? 'your information'}</Text><Text style={theme.typography.caption}>Only this detail will change. Your other answers will stay as they are.</Text><TextInput accessibilityLabel={`Correct ${LABELS[correctionField] ?? 'information'}`} value={correctionValueText} onChangeText={setCorrectionValueText} keyboardType={NUMERIC_FIELDS.has(correctionField) ? 'decimal-pad' : 'default'} returnKeyType="done" style={[styles.input, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]} placeholder="Enter the corrected value" placeholderTextColor={theme.colors.textMuted} /><View style={styles.actions}><PrimaryButton title="Save correction" onPress={submitCorrection} loading={sending} /><Pressable accessibilityRole="button" accessibilityLabel="Cancel correction" onPress={() => { setCorrectionField(null); setCorrectionValueText(''); }} style={styles.touchAction}><Text style={[theme.typography.caption, styles.link]}>Cancel</Text></Pressable></View></Card> : null}
      {response?.onboardingCompleted ? <Card style={styles.card}><Text style={theme.typography.h3}>You’re ready</Text><Text style={theme.typography.body}>Your profile can stay lightweight. You can refine it later from Profile.</Text></Card> : null}
      {response && !response.onboardingCompleted ? <PrimaryButton title="Finish onboarding" onPress={() => void send('I am ready to finish onboarding.', 'complete_onboarding')} loading={sending} /> : null}
    </ScrollView>
    <View style={[styles.composer, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}><TextInput accessibilityLabel="Message Nemo" value={input} onChangeText={setInput} placeholder="Tell Nemo anything about your money..." placeholderTextColor={theme.colors.textMuted} editable={!sending} multiline style={[styles.input, { color: theme.colors.textPrimary, borderColor: theme.colors.borderStrong }]} onSubmitEditing={() => { void send(input); setInput(''); }} /><View style={styles.composerActions}><Pressable accessibilityRole="button" accessibilityLabel={isRecordingActive ? 'Stop recording' : 'Start voice message'} onPress={() => { triggerCalmHaptic('light'); if (isRecordingActive) void stopAndTranscribe(); else void startRecording(); }} disabled={sending} style={styles.voiceButton}><Text style={{ color: theme.colors.primary, fontWeight: '600' }}>{isRecordingActive ? 'Stop' : 'Voice'}</Text></Pressable><PrimaryButton title={sending ? 'Thinking...' : 'Send'} onPress={() => { const text = input; setInput(''); void send(text); }} loading={sending} /></View></View>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({ container: { flex: 1 }, content: { padding: 16, gap: 12, paddingBottom: 24 }, hero: { alignItems: 'center', gap: 6 }, center: { textAlign: 'center' }, messageRow: { maxWidth: '92%', gap: 3 }, compactMessageRow: { marginTop: -6 }, userRow: { alignSelf: 'flex-end', alignItems: 'flex-end' }, nemoRow: { alignSelf: 'flex-start', alignItems: 'flex-start' }, messageLabel: { paddingHorizontal: 4 }, bubble: { padding: 14, borderRadius: 18, borderWidth: 1 }, userBubble: { borderBottomRightRadius: 6 }, nemoBubble: { borderBottomLeftRadius: 6 }, thinkingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6, paddingVertical: 4 }, card: { gap: 8 }, supportingText: { marginTop: -2 }, extractedRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingVertical: 6 }, valueBlock: { flex: 1, gap: 2 }, valueText: { flexShrink: 1 }, reviewRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 }, statusText: { textAlign: 'right', maxWidth: 100 }, smallAction: { minHeight: 44, minWidth: 60, alignItems: 'flex-end', justifyContent: 'center' }, touchAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 }, row: { marginTop: 1, flex: 1 }, actions: { gap: 10, marginTop: 8 }, inlineActions: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingHorizontal: 4 }, link: { textAlign: 'center', textDecorationLine: 'underline' }, composer: { borderTopWidth: 1, padding: 12, gap: 8 }, input: { minHeight: 46, maxHeight: 110, borderWidth: 1, borderRadius: 14, padding: 12 }, composerActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }, voiceButton: { minHeight: 46, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 }, voiceButtonText: { fontWeight: '600' } });
