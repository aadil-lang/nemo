import * as Speech from 'expo-speech';
import React, { useRef, useState } from 'react';
import {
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
  Card,
  PrimaryButton,
  ProvenanceBadge,
  StateBanner,
  triggerCalmHaptic,
} from '../components/DesignPrimitives';
import { NemoCharacter } from '../components/NemoCharacter';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import { NemoState } from '../types/domain';

export function NemoScreen() {
  const { theme } = useTheme();
  const {
    workspace,
    sendNemoPrompt,
    confirmProposal,
    cancelProposal,
    clearChatHistory,
  } = useNemoStore();

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  if (!workspace) return null;

  const messages = workspace.chatMessages;
  const lastNemoMsg = [...messages].reverse().find((m) => m.role === 'nemo');
  const activeState: NemoState = listening
    ? 'listening'
    : sending
      ? 'thinking'
      : lastNemoMsg?.nemoState ?? 'idle';

  const submitPrompt = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || sending) return;
    setInput('');
    setVoiceNote(null);
    setSending(true);
    try {
      await sendNemoPrompt(clean);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120);
    } finally {
      setSending(false);
    }
  };

  React.useEffect(() => {
    if (speakReplies && lastNemoMsg?.content) {
      try {
        Speech.stop();
        Speech.speak(lastNemoMsg.content, { rate: 0.98 });
      } catch {
        // ignore if unsupported
      }
    }
  }, [lastNemoMsg?.id, speakReplies]);

  const handleVoiceConversation = () => {
    setVoiceNote(null);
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
        rec.lang = workspace.profile.locale || 'en-IN';
        setListening(true);
        rec.onresult = (ev) => {
          const text = ev.results?.[0]?.[0]?.transcript ?? '';
          if (text) {
            setListening(false);
            submitPrompt(text);
          }
        };
        rec.onerror = () => {
          setListening(false);
          setVoiceNote('Microphone capture unavailable. You can type or use keyboard dictation below.');
        };
        rec.onend = () => setListening(false);
        rec.start();
        return;
      }
    }

    setListening(true);
    setTimeout(() => {
      setListening(false);
      setVoiceNote(
        'Tap the microphone on your mobile keyboard to dictate directly into the message box, and turn on "Speak replies" for hands-free voice answers.',
      );
    }, 900);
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
        {/* Full Nemo Character Experience */}
        <Card tone="elevated" style={styles.heroCard}>
          <NemoCharacter state={activeState} presentation="full" />
          <Text style={[theme.typography.h2, { marginTop: 8 }]}>Ask Nemo</Text>
          <Text style={[theme.typography.caption, { textAlign: 'center' }]}>
            Grounded in your live figures · Never invents numbers · Always confirms before saving
          </Text>
          <View style={styles.controlsRow}>
            <Pressable
              onPress={handleVoiceConversation}
              style={[
                styles.controlPill,
                {
                  backgroundColor: listening ? theme.colors.primaryTint : theme.colors.surface,
                  borderColor: listening ? theme.colors.primary : theme.colors.border,
                },
              ]}
            >
              <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                {listening ? '🎤 Listening...' : '🎤 Voice Input'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (speakReplies) Speech.stop();
                setSpeakReplies((v) => !v);
              }}
              style={[
                styles.controlPill,
                {
                  backgroundColor: speakReplies ? theme.colors.primaryTint : theme.colors.surface,
                  borderColor: speakReplies ? theme.colors.primary : theme.colors.border,
                },
              ]}
            >
              <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
                {speakReplies ? '🔊 Voice Replies On' : '🔈 Speak Replies'}
              </Text>
            </Pressable>
            <Pressable
              onPress={clearChatHistory}
              style={[
                styles.controlPill,
                { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
              ]}
            >
              <Text style={theme.typography.caption}>New chat</Text>
            </Pressable>
          </View>
        </Card>

        {voiceNote ? (
          <StateBanner kind="attention" title="Voice conversation" message={voiceNote} />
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
                  <Text style={[theme.typography.caption, { fontWeight: '700', marginBottom: 4 }]}>
                    {isUser ? 'You' : 'Nemo'}
                  </Text>
                  <Text style={theme.typography.body}>{msg.content}</Text>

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
                    <Card
                      tone={
                        msg.proposal.status === 'confirmed'
                          ? 'mint'
                          : msg.proposal.status === 'cancelled'
                            ? 'elevated'
                            : 'amber'
                      }
                      style={{ marginTop: 10, padding: 12, gap: 8 }}
                    >
                      <Text style={theme.typography.label}>
                        {msg.proposal.status === 'pending_confirmation'
                          ? 'CONFIRMATION REQUIRED'
                          : msg.proposal.status === 'confirmed'
                            ? 'CONFIRMED & SAVED'
                            : 'CANCELLED'}
                      </Text>
                      <Text style={theme.typography.bodyMedium}>{msg.proposal.summary}</Text>
                      {msg.proposal.status === 'pending_confirmation' ? (
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <PrimaryButton
                            title="Cancel"
                            variant="ghost"
                            onPress={() => cancelProposal(msg.id)}
                            style={{ flex: 1, minHeight: 40 }}
                          />
                          <PrimaryButton
                            title="Confirm & Save"
                            onPress={() => {
                              triggerCalmHaptic('success');
                              confirmProposal(msg.id, msg.proposal!);
                            }}
                            style={{ flex: 1.3, minHeight: 40 }}
                          />
                        </View>
                      ) : null}
                    </Card>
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
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder="Ask Nemo or say 'Add ₹450 expense for groceries'..."
          placeholderTextColor={theme.colors.textMuted}
          onSubmitEditing={() => submitPrompt(input)}
          returnKeyType="send"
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
          onPress={() => submitPrompt(input)}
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
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
  },
  sendBtn: {
    minHeight: 44,
    paddingHorizontal: 18,
  },
});
