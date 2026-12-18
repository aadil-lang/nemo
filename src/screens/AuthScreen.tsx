import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Card, PrimaryButton, StateBanner } from '../components/DesignPrimitives';
import { NemoCharacter } from '../components/NemoCharacter';
import { SegmentedControl } from '../components/SegmentedControl';
import { isSupabaseConfigured } from '../services/supabase/client';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';

const WELCOME_BENEFITS: Array<{
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
}> = [
  {
    icon: 'wallet-outline',
    text: 'Separate verified cash on hand from projected spending allowance.',
  },
  {
    icon: 'pie-chart-outline',
    text: 'Track budgets, savings goals, and bank PDFs at your own pace.',
  },
  {
    icon: 'shield-checkmark-outline',
    text: 'Ask Nemo anytime — every financial change waits for your confirmation.',
  },
];

export function AuthScreen() {
  const { theme, reducedMotion } = useTheme();
  const { signIn, signUp, enterLocalWorkspace } = useNemoStore();

  const [stage, setStage] = useState<'welcome' | 'auth'>('welcome');
  const [mode, setMode] = useState<'signin' | 'signup'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stageFade = useRef(new Animated.Value(1)).current;
  const stageSlide = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reducedMotion) {
      stageFade.setValue(1);
      stageSlide.setValue(0);
      return;
    }
    stageFade.setValue(0);
    stageSlide.setValue(10);
    Animated.parallel([
      Animated.timing(stageFade, {
        toValue: 1,
        duration: theme.motion.normal,
        useNativeDriver: true,
      }),
      Animated.timing(stageSlide, {
        toValue: 0,
        duration: theme.motion.normal,
        useNativeDriver: true,
      }),
    ]).start();
  }, [stage, reducedMotion, stageFade, stageSlide, theme.motion.normal]);

  const openAuthStage = (targetMode: 'signin' | 'signup') => {
    setMode(targetMode);
    setError(null);
    setStage('auth');
  };

  const handleSubmit = async () => {
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'signin'
          ? await signIn(email, password)
          : await signUp(email, password, name);
      if (!res.ok) {
        setError(res.error ?? 'Authentication failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLocalStart = async () => {
    setError(null);
    setLoading(true);
    try {
      await enterLocalWorkspace(name || 'Friend', email || 'local@nemo.app');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: theme.colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <Animated.View
          style={{
            opacity: stageFade,
            transform: [{ translateY: stageSlide }],
            gap: 20,
          }}
        >
          {stage === 'welcome' ? (
            <>
              <View style={styles.hero}>
                <NemoCharacter
                  state="idle"
                  presentation="onboarding"
                  message="Understand your money. Make better decisions. Build healthier financial habits with Nemo."
                />
                <Text style={[theme.typography.h1, styles.brandTitle]}>Nemo</Text>
                <Text style={[theme.typography.body, styles.brandSubtitle]}>
                  Your calm AI financial companion
                </Text>
              </View>

              <Card style={[styles.card, { borderColor: theme.colors.heroBorder }]}>
                <View style={styles.benefitList}>
                  {WELCOME_BENEFITS.map((item) => (
                    <View key={item.text} style={styles.benefitRow}>
                      <View
                        style={[
                          styles.benefitIcon,
                          {
                            backgroundColor: theme.colors.iconBadgeTeal,
                            borderColor: theme.colors.border,
                          },
                        ]}
                      >
                        <Ionicons name={item.icon} size={18} color={theme.colors.primary} />
                      </View>
                      <Text style={[theme.typography.body, { flex: 1 }]}>{item.text}</Text>
                    </View>
                  ))}
                </View>

                <PrimaryButton
                  title="Get Started"
                  onPress={() => openAuthStage('signup')}
                  style={{ marginTop: 6 }}
                />
                <PrimaryButton
                  title="Sign In"
                  variant="ghost"
                  onPress={() => openAuthStage('signin')}
                />

                {!isSupabaseConfigured ? (
                  <View style={[styles.localBox, { borderTopColor: theme.colors.border }]}>
                    <Text style={theme.typography.caption}>
                      Supabase is not configured — explore safely in an isolated local workspace.
                    </Text>
                    <PrimaryButton
                      title="Start Local Workspace"
                      onPress={handleLocalStart}
                      variant="secondary"
                      loading={loading}
                      style={{ marginTop: 10 }}
                    />
                  </View>
                ) : null}
              </Card>
            </>
          ) : (
            <>
              <View style={styles.authHeaderRow}>
                <Pressable
                  onPress={() => {
                    setError(null);
                    setStage('welcome');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Back to Welcome"
                  style={styles.backBtn}
                >
                  <Ionicons name="arrow-back" size={18} color={theme.colors.primary} />
                  <Text
                    style={[
                      theme.typography.bodyMedium,
                      { color: theme.colors.primary },
                    ]}
                  >
                    Welcome
                  </Text>
                </Pressable>
              </View>

              <View style={styles.hero}>
                <NemoCharacter
                  state="idle"
                  presentation="compact"
                  message={
                    mode === 'signup'
                      ? 'Create your private Nemo space in seconds.'
                      : 'Welcome back — sign in to sync your workspace.'
                  }
                />
              </View>

              <Card style={styles.card}>
                <SegmentedControl
                  options={[
                    { key: 'signup', label: 'Create account' },
                    { key: 'signin', label: 'Sign in' },
                  ]}
                  value={mode}
                  onChange={(next) => {
                    setMode(next);
                    setError(null);
                  }}
                  accessibilityLabel="Authentication mode"
                />

                {error ? (
                  <StateBanner kind="error" title="Check your details" message={error} />
                ) : null}

                {mode === 'signup' ? (
                  <View style={styles.field}>
                    <Text style={theme.typography.label}>YOUR NAME</Text>
                    <TextInput
                      value={name}
                      onChangeText={setName}
                      placeholder="How Nemo should address you"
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
                  </View>
                ) : null}

                <View style={styles.field}>
                  <Text style={theme.typography.label}>EMAIL</Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    placeholder="you@example.com"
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
                </View>

                <View style={styles.field}>
                  <Text style={theme.typography.label}>PASSWORD</Text>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    placeholder="Minimum 6 characters"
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
                </View>

                <PrimaryButton
                  title={mode === 'signup' ? 'Continue with Nemo' : 'Sign in to Nemo'}
                  onPress={handleSubmit}
                  loading={loading}
                  style={{ marginTop: 8 }}
                />

                {!isSupabaseConfigured ? (
                  <View style={[styles.localBox, { borderTopColor: theme.colors.border }]}>
                    <Text style={theme.typography.caption}>
                      Supabase environment variables are not set yet — you can explore with an
                      isolated local workspace right away (no fabricated sample numbers).
                    </Text>
                    <PrimaryButton
                      title="Start Local Workspace"
                      onPress={handleLocalStart}
                      variant="secondary"
                      loading={loading}
                      style={{ marginTop: 10 }}
                    />
                  </View>
                ) : null}
              </Card>
            </>
          )}
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: {
    padding: 20,
    paddingTop: 28,
    paddingBottom: 32,
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
  hero: {
    alignItems: 'center',
    gap: 6,
  },
  brandTitle: {
    marginTop: 6,
    textAlign: 'center',
  },
  brandSubtitle: {
    textAlign: 'center',
  },
  card: {
    gap: 12,
  },
  benefitList: {
    gap: 12,
    marginBottom: 4,
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  benefitIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingRight: 12,
  },
  field: {
    gap: 6,
  },
  input: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  localBox: {
    marginTop: 10,
    paddingTop: 14,
    borderTopWidth: 1,
  },
});
