import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Ionicons,
} from '@expo/vector-icons';
import {
  Card,
  PrimaryButton,
  ProvenanceBadge,
  StateBanner,
  triggerCalmHaptic,
} from '../components/DesignPrimitives';
import { CompanionStage } from '../components/CompanionStage';
import { NemoCharacter } from '../components/NemoCharacter';
import { useVoiceConversation } from '../hooks/useVoiceConversation';
import {
  getNemoHeroBubbleCopy,
  selectChatNemoState,
} from '../services/character/nemoCharacterMotion';
import { buildProposalPresentation } from '../services/ai/proposalPresentation';
import {
  canSubmitTranscript,
  formatRecordingDuration,
  mapVoicePhaseToNemoState,
  VoiceLanguagePreference,
} from '../services/voice/voiceHelpers';
import { AgentTurnError } from '../services/ai/agentClient';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import { NemoState } from '../types/domain';
import { generateUuid } from '../utils/uuid';

const LANGUAGE_OPTIONS: Array<{ key: VoiceLanguagePreference; label: string }> = [
  { key: 'auto', label: 'Auto (EN/HI)' },
  { key: 'en', label: 'English' },
  { key: 'hi', label: 'हिन्दी' },
];

const RATE_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0.9, label: '0.9x' },
  { value: 0.98, label: '1.0x' },
  { value: 1.15, label: '1.15x' },
];

export function NemoScreen() {
  const { theme } = useTheme();
  const {
    session,
    workspace,
    sendNemoPrompt,
    confirmProposal,
    cancelProposal,
    clearChatHistory,
    retrySupabaseSync,
    nemoMessageDrafts,
    saveNemoMessageDraft,
    restoreNemoMessageDraft,
    submitNemoMessageDraft,
    pendingNemoPrompt,
    clearPendingNemoPrompt,
    openCareerBreakSimulation,
  } = useNemoStore();

  const [input, setInput] = useState('');

  useEffect(() => {
    if (pendingNemoPrompt) {
      setInput(pendingNemoPrompt);
      clearPendingNemoPrompt();
    }
  }, [pendingNemoPrompt, clearPendingNemoPrompt]);
  const [sending, setSending] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [languagePref, setLanguagePref] = useState<VoiceLanguagePreference>('auto');
  const [speechRate, setSpeechRate] = useState<number>(0.98);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [confirmingMsgId, setConfirmingMsgId] = useState<string | null>(null);
  const [cancellingMsgId, setCancellingMsgId] = useState<string | null>(null);
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [proposalErrorKind, setProposalErrorKind] = useState<AgentTurnError['kind'] | null>(null);
  const [showVoicePrefs, setShowVoicePrefs] = useState(false);
  const [transcriptMessageId, setTranscriptMessageId] = useState<string | null>(null);
  const [nemoDraftId, setNemoDraftId] = useState<string | null>(null);
  const [nemoDraftClientMessageId, setNemoDraftClientMessageId] = useState<string | null>(null);
  const restoredDraftUserRef = useRef<string | null>(null);
  const [executionReceipts, setExecutionReceipts] = useState<Record<string, { outcome: 'confirmed' | 'already_confirmed'; refreshPending: boolean }>>({});
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const {
    voiceState,
    recordingDurationMs,
    isRecordingActive,
    isSpeaking,
    startRecording,
    stopAndTranscribe,
    cancelVoiceFlow,
    setTranscriptDraft,
    setSubmittingConfirmed,
    resetVoiceFlow,
    speakText,
    stopSpeech,
  } = useVoiceConversation({
    accessToken: session?.accessToken,
    locale: workspace?.profile.locale,
    languagePref,
    speechRate,
  });

  const messages = workspace?.chatMessages ?? [];
  const hasConversation = messages.some((message) => message.role === 'user');
  const lastNemoMsg = [...messages].reverse().find((m) => m.role === 'nemo');
  const lastSpokenIdRef = useRef<string | null>(lastNemoMsg?.id ?? null);

  useEffect(() => {
    if (!session?.userId) {
      restoredDraftUserRef.current = null;
      setNemoDraftId(null);
      setNemoDraftClientMessageId(null);
      return;
    }
    if (restoredDraftUserRef.current === session.userId || input.trim()) return;
    const draft = nemoMessageDrafts
      .filter((item) => item.status !== 'submitted' && item.status !== 'discarded')
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    restoredDraftUserRef.current = session.userId;
    if (draft) {
      setInput(draft.content);
      setNemoDraftId(draft.draftId);
      setNemoDraftClientMessageId(draft.clientMessageId);
      void restoreNemoMessageDraft(draft.draftId);
    }
  }, [input, nemoMessageDrafts, restoreNemoMessageDraft, session?.userId]);

  useEffect(() => {
    if (!lastNemoMsg?.id || lastNemoMsg.id === lastSpokenIdRef.current) return;
    lastSpokenIdRef.current = lastNemoMsg.id;

    if (speakReplies && lastNemoMsg.content) {
      setSpeechError(null);
      const isSensitive = Boolean(lastNemoMsg.proposal);
      speakText(lastNemoMsg.content, {
        speakEnabled: speakReplies,
        isSensitive,
        onError: (msg) => setSpeechError(msg),
      });
    }
  }, [lastNemoMsg?.id, lastNemoMsg?.content, lastNemoMsg?.proposal, speakReplies, speakText]);

  if (!workspace) return null;

  const voiceOverlayState =
    voiceState.phase !== 'idle'
      ? mapVoicePhaseToNemoState(voiceState.phase, sending)
      : undefined;

  const activeState: NemoState = selectChatNemoState({
    isRecordingActive: isRecordingActive || voiceState.phase === 'recording',
    isSubmitting: sending || voiceState.phase === 'transcribing',
    lastMessageState: voiceOverlayState ?? lastNemoMsg?.nemoState,
  });

  const submitPrompt = async (textToSend: string, clientMessageId?: string): Promise<boolean> => {
    const clean = textToSend.trim();
    if (!clean || sending) return false;
    setInput('');
    setSending(true);
    try {
      await sendNemoPrompt(clean, clientMessageId ? { clientMessageId } : undefined);
      if (nemoDraftId) {
        await submitNemoMessageDraft(nemoDraftId);
        setNemoDraftId(null);
        setNemoDraftClientMessageId(null);
      }
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120);
      return true;
    } catch {
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleConfirmTranscript = async () => {
    if (!canSubmitTranscript(voiceState) || sending) return;
    setSubmittingConfirmed(true);
    const confirmedText = voiceState.transcriptDraft.trim();
    const messageId = transcriptMessageId ?? generateUuid();
    triggerCalmHaptic('light');
    const sent = await submitPrompt(confirmedText, messageId);
    if (sent) {
      resetVoiceFlow();
      setTranscriptMessageId(null);
    } else {
      setSubmittingConfirmed(false);
      setTranscriptMessageId(messageId);
    }
  };

  useEffect(() => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    const timer = setTimeout(() => {
      const clientMessageId = nemoDraftClientMessageId ?? generateUuid();
      void saveNemoMessageDraft({ draftId: nemoDraftId ?? undefined, clientMessageId, content: trimmed }).then((draft) => {
        setNemoDraftId(draft.draftId);
        setNemoDraftClientMessageId(draft.clientMessageId);
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [input, sending, nemoDraftId, nemoDraftClientMessageId, saveNemoMessageDraft]);

  const handleSaveVoiceDraft = async () => {
    const content = voiceState.transcriptDraft.trim();
    if (!content) return;
    const draft = await saveNemoMessageDraft({
      draftId: nemoDraftId ?? undefined,
      clientMessageId: transcriptMessageId ?? nemoDraftClientMessageId ?? generateUuid(),
      content,
    });
    setNemoDraftId(draft.draftId);
    setNemoDraftClientMessageId(draft.clientMessageId);
    await cancelVoiceFlow();
  };

  const handleVoiceButtonPress = async () => {
    triggerCalmHaptic('light');
    setSpeechError(null);
    if (voiceState.phase === 'recording') {
      await stopAndTranscribe();
      return;
    }
    if (voiceState.phase === 'idle' || voiceState.phase === 'error') {
      await startRecording();
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* Compact Nemo identity; preferences remain secondary to conversation. */}
        <View style={styles.identityRow}>
          <NemoCharacter state={activeState} presentation="compact" />
          <View style={styles.identityCopy}>
            <Text style={theme.typography.h2}>Ask Nemo</Text>
            <Text style={theme.typography.caption}>
              Ask about your money, get grounded explanations, or prepare an action for approval.
            </Text>
          </View>
          <Pressable
            onPress={() => setShowVoicePrefs((value) => !value)}
            accessibilityRole="button"
            accessibilityLabel="Voice and playback preferences"
            accessibilityState={{ expanded: showVoicePrefs }}
            hitSlop={6}
            style={styles.iconButton}
          >
            <Ionicons name="options-outline" size={22} color={theme.colors.primary} />
          </Pressable>
        </View>

        {!hasConversation ? (
          <CompanionStage
            variant="hero"
            state={activeState}
            title="What would you like to understand?"
            subtitle="Ask a question in your own words. Nemo explains what is known and flags uncertainty."
            message={getNemoHeroBubbleCopy(activeState)}
          >
            {lastNemoMsg?.followUpSuggestions?.slice(0, 3).map((suggestion) => (
              <Pressable
                key={suggestion}
                onPress={() => submitPrompt(suggestion)}
                accessibilityRole="button"
                accessibilityLabel={`Ask Nemo: ${suggestion}`}
                style={[styles.emptySuggestion, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
              >
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.primary }]}>{suggestion}</Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => openCareerBreakSimulation('Nemo')}
              accessibilityRole="button"
              accessibilityLabel="Launch career break simulation workspace"
              style={[styles.emptySuggestion, { borderColor: theme.colors.primary, backgroundColor: theme.colors.surface }]}
            >
              <Text style={[theme.typography.bodyMedium, { color: theme.colors.primary }]}>
                Simulate a career break →
              </Text>
            </Pressable>
          </CompanionStage>
        ) : null}

        {showVoicePrefs ? (
          <Text style={[theme.typography.caption, styles.preferencesLabel]}>
            Voice and playback preferences
          </Text>
        ) : null}

        {/* Voice & Playback Preferences */}
        {showVoicePrefs ? <Card tone="elevated" style={styles.heroCard}>
          <Text style={[theme.typography.h2, { marginTop: 4 }]}>Voice & Playback</Text>
          <Text style={[theme.typography.caption, { textAlign: 'center' }]}>
            Grounded in your live figures · Never invents numbers · Always confirms before saving
          </Text>

          <View style={styles.controlsRow}>
            <Pressable
              onPress={handleVoiceButtonPress}
              disabled={
                voiceState.phase === 'requesting_permission' ||
                voiceState.phase === 'transcribing'
              }
              accessibilityRole="button"
              accessibilityLabel={
                voiceState.phase === 'recording'
                  ? 'Stop recording and transcribe'
                  : 'Start voice recording'
              }
              style={[
                styles.controlPill,
                {
                  backgroundColor:
                    voiceState.phase === 'recording'
                      ? theme.colors.negativeBg
                      : theme.colors.surface,
                  borderColor:
                    voiceState.phase === 'recording'
                      ? theme.colors.negativeAccent
                      : theme.colors.border,
                },
              ]}
            >
              <Text
                style={[
                  theme.typography.caption,
                  {
                    color:
                      voiceState.phase === 'recording'
                        ? theme.colors.negativeText
                        : theme.colors.primary,
                    fontWeight: '600',
                  },
                ]}
              >
                {voiceState.phase === 'requesting_permission'
                  ? 'Checking microphone...'
                  : voiceState.phase === 'recording'
                    ? `Stop (${formatRecordingDuration(recordingDurationMs)})`
                    : voiceState.phase === 'transcribing'
                      ? 'Transcribing...'
                      : 'Push to Talk'}
              </Text>
            </Pressable>

            {voiceState.phase === 'recording' ? (
              <Pressable
                onPress={cancelVoiceFlow}
                accessibilityRole="button"
                accessibilityLabel="Cancel recording"
                style={[
                  styles.controlPill,
                  { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
                ]}
              >
                <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
                  Cancel
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => {
                triggerCalmHaptic('light');
                if (speakReplies) stopSpeech();
                setSpeakReplies((v) => !v);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: speakReplies }}
              accessibilityLabel={speakReplies ? 'Turn off spoken replies' : 'Turn on spoken replies'}
              style={[
                styles.controlPill,
                {
                  backgroundColor: speakReplies ? theme.colors.primaryTint : theme.colors.surface,
                  borderColor: speakReplies ? theme.colors.primary : theme.colors.border,
                },
              ]}
            >
              <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                {speakReplies ? 'Voice replies on' : 'Speak replies'}
              </Text>
            </Pressable>

            {isSpeaking ? (
              <Pressable
                onPress={stopSpeech}
                accessibilityRole="button"
                accessibilityLabel="Stop speaking"
                style={[
                  styles.controlPill,
                  {
                    backgroundColor: theme.colors.attentionBg,
                    borderColor: theme.colors.attentionAccent,
                  },
                ]}
              >
                <Text style={[theme.typography.caption, { color: theme.colors.attentionText, fontWeight: '600' }]}>
                  ⏹ Stop Voice
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => {
                Alert.alert(
                  'Clear conversation history?',
                  'This removes your existing Nemo conversation history from this account. Your financial records are not affected.',
                  [
                    { text: 'Keep history', style: 'cancel' },
                    { text: 'Clear history', style: 'destructive', onPress: () => void clearChatHistory() },
                  ],
                );
              }}
              accessibilityRole="button"
              accessibilityLabel="Clear conversation history"
              style={[
                styles.controlPill,
                { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
              ]}
            >
              <Text style={theme.typography.caption}>Clear history</Text>
            </Pressable>
          </View>

          {/* Language & Speech Rate Controls */}
          <View style={styles.voicePrefsRow}>
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = languagePref === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setLanguagePref(opt.key)}
                  accessibilityRole="button"
                  accessibilityLabel={`Voice language: ${opt.label}`}
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.prefChip,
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
                        fontSize: 11,
                        color: active ? theme.colors.primary : theme.colors.textSecondary,
                        fontWeight: active ? '700' : '400',
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}

            {speakReplies
              ? RATE_OPTIONS.map((r) => {
                  const active = speechRate === r.value;
                  return (
                    <Pressable
                      key={r.label}
                      onPress={() => setSpeechRate(r.value)}
                      accessibilityRole="button"
                      accessibilityLabel={`Speech rate ${r.label}`}
                      accessibilityState={{ selected: active }}
                      style={[
                        styles.prefChip,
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
                            fontSize: 11,
                            color: active ? theme.colors.primary : theme.colors.textSecondary,
                            fontWeight: active ? '700' : '400',
                          },
                        ]}
                      >
                        {r.label}
                      </Text>
                    </Pressable>
                  );
                })
              : null}
          </View>
        </Card> : null}

        {/* Active Voice Status / Errors */}
        {voiceState.phase === 'recording' ? (
          <StateBanner
            kind="attention"
            title="Listening to your voice note"
            message="Speak naturally in English, Hindi, or Hinglish. Tap Stop when finished — you will review the text before sending."
          />
        ) : null}

        {voiceState.phase === 'transcribing' ? (
          <StateBanner
            kind="loading"
            title="Transcribing audio"
            message="Converting your voice note into editable text..."
          />
        ) : null}

        {voiceState.phase === 'error' && voiceState.errorMessage ? (
          <StateBanner
            kind="error"
            title="Voice input issue"
            message={voiceState.errorMessage}
            actionLabel="Dismiss"
            onAction={resetVoiceFlow}
          />
        ) : null}

        {speechError ? (
          <StateBanner
            kind="attention"
            title="Voice playback"
            message={speechError}
            actionLabel="Dismiss"
            onAction={() => setSpeechError(null)}
          />
        ) : null}

        {proposalError ? (
          <StateBanner
            kind="error"
                          title={
                            proposalErrorKind === 'timeout' || proposalErrorKind === 'network'
                              ? 'Action status is unknown — proposal remains pending'
                              : 'Could not save action'
                          }
            message={proposalError}
            actionLabel="Dismiss"
            onAction={() => setProposalError(null)}
          />
        ) : null}

        {/* Transcript Review Workbench */}
        {voiceState.phase === 'reviewing' ? (
          <Card tone="mint" style={styles.reviewCard}>
            <Text style={[theme.typography.label, { color: theme.colors.primary }]}>
              REVIEW & EDIT TRANSCRIPT BEFORE SENDING
            </Text>
            <Text style={theme.typography.caption}>
              Verify amounts, dates, and account names before sending to Nemo.
            </Text>
            <TextInput
              value={voiceState.transcriptDraft}
              onChangeText={setTranscriptDraft}
              multiline
              placeholder="Edit recognised text..."
              placeholderTextColor={theme.colors.textMuted}
              style={[
                styles.reviewInput,
                {
                  color: theme.colors.textPrimary,
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.borderStrong,
                  borderRadius: theme.radius.input,
                },
              ]}
            />
            <View style={styles.reviewActions}>
              <PrimaryButton
                title="Cancel"
                variant="ghost"
                onPress={cancelVoiceFlow}
                style={{ flex: 1, minHeight: 40 }}
              />
              <PrimaryButton
                title="Retry"
                variant="secondary"
                onPress={async () => {
                  await cancelVoiceFlow();
                  await startRecording();
                }}
                style={{ flex: 1, minHeight: 40 }}
              />
              <PrimaryButton
                title="Save draft"
                variant="ghost"
                onPress={() => void handleSaveVoiceDraft()}
                style={{ flex: 1.1, minHeight: 40 }}
              />
              <PrimaryButton
                title="Send"
                onPress={handleConfirmTranscript}
                disabled={!canSubmitTranscript(voiceState) || sending}
                loading={sending}
                style={{ flex: 1.3, minHeight: 40 }}
              />
            </View>
          </Card>
        ) : null}

        {/* Conversation Thread */}
        <View style={styles.thread}>
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <View
                key={msg.id}
                style={[
                  styles.bubbleWrap,
                  isUser ? styles.alignEnd : styles.alignStart,
                ]}
              >
                <Card
                  tone={isUser ? 'mint' : 'default'}
                  style={[
                    styles.bubble,
                    {
                      borderColor: isUser ? theme.colors.primary : theme.colors.border,
                    },
                  ]}
                >
                  <View style={styles.bubbleHeader}>
                    <Text style={[theme.typography.caption, { fontWeight: '700' }]}>
                      {isUser ? 'You' : 'Nemo'}
                    </Text>
                    {!isUser ? (
                      <Pressable
                        onPress={() => {
                          setSpeechError(null);
                          if (isSpeaking) {
                            stopSpeech();
                          } else {
                            speakText(msg.content, {
                              force: true,
                              onError: (err) => setSpeechError(err),
                            });
                          }
                        }}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Read Nemo message aloud"
                      >
                        <Text style={[theme.typography.caption, { color: theme.colors.primary }]}>
                          {isSpeaking ? '⏹ Stop' : '🔊 Listen'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                  <Text style={theme.typography.body}>{msg.content}</Text>

                  {isUser && msg.deliveryStatus && msg.deliveryStatus !== 'sent' ? (
                    <View style={styles.deliveryStatus}>
                      <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>
                        {msg.deliveryStatus === 'processing_unknown'
                          ? 'Nemo may still be processing this request.'
                          : msg.deliveryError ?? 'Nemo could not complete this request.'}
                      </Text>
                      <PrimaryButton
                        title="Retry request"
                        variant="secondary"
                        onPress={() => void submitPrompt(msg.content, msg.id)}
                        disabled={sending}
                        style={styles.retryButton}
                      />
                    </View>
                  ) : null}

                  {/* Grounded Facts */}
                  {msg.groundedFacts && msg.groundedFacts.length > 0 ? (
                    <View style={styles.factsWrap}>
                      {msg.groundedFacts.map((fact, idx) => (
                        <View
                          key={`${fact.label}-${idx}`}
                          style={[
                            styles.factChip,
                            {
                              backgroundColor: theme.colors.background,
                              borderColor: theme.colors.border,
                            },
                          ]}
                        >
                          <Text style={theme.typography.caption}>{fact.label}: </Text>
                          <Text style={[theme.typography.caption, theme.typography.numeric, { fontWeight: '700' }]}>
                            {fact.value}
                          </Text>
                          <ProvenanceBadge provenance={fact.provenance} />
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {/* Explicit Confirmation Gate for Financial Mutations */}
                  {msg.proposal ? (
                    (() => {
                      const presentation = buildProposalPresentation(
                        msg.proposal!,
                        workspace.profile.currency,
                        workspace.profile.locale,
                      );
                      const receipt = executionReceipts[msg.proposal!.id];
                      return (
                    <Card
                      tone={
                        msg.proposal.status === 'confirmed'
                          ? 'mint'
                          : msg.proposal.status === 'cancelled'
                            ? 'elevated'
                            : 'amber'
                      }
                      style={{ marginTop: 10, padding: 12, gap: 8, overflow: 'hidden' }}
                    >
                      <Text style={theme.typography.label}>
                        {msg.proposal.status === 'pending_confirmation'
                          ? 'CONFIRMATION REQUIRED'
                          : msg.proposal.status === 'confirmed'
                            ? 'CONFIRMED & SAVED'
                            : 'CANCELLED'}
                      </Text>
                      {msg.proposal.status === 'pending_confirmation' ? (
                        <Text style={[theme.typography.caption, { color: theme.colors.attentionText }]}>Nothing changes until you approve this action.</Text>
                      ) : receipt ? (
                        <Text style={[theme.typography.caption, { color: theme.colors.positiveText }]}>Server confirmed: {receipt.outcome === 'already_confirmed' ? 'already executed' : 'executed'}.</Text>
                      ) : null}
                      <Text style={theme.typography.bodyMedium}>{msg.proposal.summary}</Text>
                      <View style={[styles.proposalDetails, { borderTopColor: theme.colors.border }]}>
                        <Text style={theme.typography.caption}>{presentation.operationLabel}</Text>
                        {presentation.details.map((detail) => {
                          const isLongValue = detail.value.length > 20;
                          return (
                            <View
                              key={detail.label}
                              style={[
                                styles.proposalDetailRow,
                                isLongValue ? { flexDirection: 'column', gap: 2 } : null,
                              ]}
                            >
                              <Text style={[theme.typography.caption, { flexShrink: 0 }]}>{detail.label}</Text>
                              <Text
                                numberOfLines={isLongValue ? 2 : undefined}
                                ellipsizeMode="middle"
                                style={[
                                  isLongValue ? theme.typography.caption : theme.typography.bodyMedium,
                                  theme.typography.numeric,
                                  isLongValue
                                    ? { width: '100%' }
                                    : { flex: 1, flexShrink: 1, textAlign: 'right' },
                                ]}
                              >
                                {detail.value}
                              </Text>
                            </View>
                          );
                        })}
                        {presentation.omittedFields.length > 0 ? (
                          <Text style={theme.typography.caption}>Not provided: {presentation.omittedFields.join(', ')}.</Text>
                        ) : null}
                      </View>
                      {receipt?.refreshPending ? (
                        <StateBanner kind="attention" title="Action succeeded; refresh pending" message="The server confirmed the action. Refresh the workspace to load the latest financial records." actionLabel="Refresh workspace" onAction={() => void retrySupabaseSync()} />
                      ) : null}
                      {msg.proposal.status === 'pending_confirmation' ? (
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <PrimaryButton
                            title="Cancel"
                            variant="ghost"
                            loading={cancellingMsgId === msg.id}
                            disabled={confirmingMsgId !== null || cancellingMsgId !== null}
                            onPress={async () => {
                              setProposalError(null);
                              setProposalErrorKind(null);
                              setCancellingMsgId(msg.id);
                              try {
                                await cancelProposal(msg.id);
                              } catch (err) {
                                setProposalError(err instanceof Error ? err.message : 'Unable to cancel this proposal.');
                                setProposalErrorKind(err instanceof AgentTurnError ? err.kind : null);
                              } finally {
                                setCancellingMsgId(null);
                              }
                            }}
                            style={{ flex: 1, minHeight: 40 }}
                          />
                          <PrimaryButton
                            title="Confirm & Save"
                            loading={confirmingMsgId === msg.id}
                            disabled={confirmingMsgId !== null || cancellingMsgId !== null}
                            onPress={async () => {
                              setProposalError(null);
                              setProposalErrorKind(null);
                              setConfirmingMsgId(msg.id);
                              try {
                                const result = await confirmProposal(msg.id, msg.proposal!);
                                setExecutionReceipts((previous) => ({ ...previous, [msg.proposal!.id]: result }));
                                triggerCalmHaptic('success');
                              } catch (err) {
                                triggerCalmHaptic('warning');
                                setProposalError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Unable to save confirmed action.',
                                );
                                setProposalErrorKind(err instanceof AgentTurnError ? err.kind : null);
                              } finally {
                                setConfirmingMsgId(null);
                              }
                            }}
                            style={{ flex: 1.3, minHeight: 40 }}
                          />
                        </View>
                      ) : null}
                    </Card>
                      );
                    })()
                  ) : null}

                  {/* Follow-up Suggestions */}
                  {msg.followUpSuggestions && msg.followUpSuggestions.length > 0 ? (
                    <View style={styles.suggestionsWrap}>
                      {msg.followUpSuggestions.map((sug) => (
                        <Pressable
                          key={sug}
                          onPress={() => submitPrompt(sug)}
                          style={[
                            styles.suggestionPill,
                            {
                              backgroundColor: theme.colors.primaryTint,
                              borderColor: theme.colors.border,
                            },
                          ]}
                        >
                          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                            {sug}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </Card>
              </View>
            );
          })}
        </View>
      </ScrollView>

      {/* Bottom Composer */}
      <View
        style={[
          styles.composer,
          {
            backgroundColor: theme.colors.surface,
            borderTopColor: theme.colors.border,
          },
        ]}
      >
        <Pressable
          onPress={handleVoiceButtonPress}
          disabled={
            voiceState.phase === 'requesting_permission' ||
            voiceState.phase === 'transcribing'
          }
          accessibilityRole="button"
          accessibilityLabel={
            voiceState.phase === 'recording'
              ? 'Stop recording and transcribe'
              : 'Start voice recording'
          }
          hitSlop={4}
          style={[
            styles.composerVoiceButton,
            {
              backgroundColor:
                voiceState.phase === 'recording'
                  ? theme.colors.negativeBg
                  : theme.colors.primaryTint,
              borderColor:
                voiceState.phase === 'recording'
                  ? theme.colors.negativeAccent
                  : theme.colors.primary,
            },
          ]}
        >
          <Ionicons
            name={voiceState.phase === 'recording' ? 'stop' : 'mic-outline'}
            size={20}
            color={
              voiceState.phase === 'recording'
                ? theme.colors.negativeText
                : theme.colors.primary
            }
          />
        </Pressable>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder="Ask Nemo or say 'Add ₹450 expense for groceries'..."
          placeholderTextColor={theme.colors.textMuted}
          multiline
          scrollEnabled
          textAlignVertical="top"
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
        <PrimaryButton
          title={sending ? '...' : 'Send'}
          onPress={() => submitPrompt(input, nemoDraftClientMessageId ?? undefined)}
          loading={sending}
          style={styles.sendBtn}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 16,
    paddingBottom: 24,
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  identityCopy: {
    flex: 1,
    gap: 2,
  },
  iconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  emptyCard: {
    gap: 10,
  },
  emptySuggestion: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
  },
  preferencesLabel: {
    marginBottom: -8,
  },
  heroCard: {
    alignItems: 'center',
    gap: 6,
  },
  controlsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
    justifyContent: 'center',
  },
  controlPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  voicePrefsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    justifyContent: 'center',
    marginTop: 4,
  },
  prefChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  reviewCard: {
    gap: 8,
  },
  reviewInput: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 72,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  reviewActions: {
    flexDirection: 'row',
    gap: 8,
  },
  thread: {
    gap: 12,
  },
  bubbleWrap: {
    width: '100%',
  },
  alignStart: {
    alignItems: 'flex-start',
  },
  alignEnd: {
    alignItems: 'flex-end',
  },
  bubble: {
    maxWidth: '92%',
  },
  bubbleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
    gap: 12,
  },
  deliveryStatus: {
    marginTop: 10,
    gap: 8,
    alignItems: 'flex-start',
  },
  proposalDetails: {
    gap: 6,
    marginTop: 4,
    paddingTop: 8,
    borderTopWidth: 1,
  },
  proposalDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  retryButton: {
    minHeight: 44,
    paddingHorizontal: 14,
  },
  factsWrap: {
    marginTop: 10,
    gap: 6,
  },
  factChip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  suggestionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
  },
  suggestionPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
  },
  composerVoiceButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    minHeight: 52,
    maxHeight: 140,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    lineHeight: 21,
  },
  sendBtn: {
    minHeight: 44,
    paddingHorizontal: 18,
  },
});
