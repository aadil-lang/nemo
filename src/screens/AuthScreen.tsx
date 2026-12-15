import React, { useState } from 'react';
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
import { Card, PrimaryButton, StateBanner } from '../components/DesignPrimitives';
import { NemoCharacter } from '../components/NemoCharacter';
import { isSupabaseConfigured } from '../services/supabase/client';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';

export function AuthScreen() {
  const { theme } = useTheme();
  const { signIn, signUp, enterLocalWorkspace } = useNemoStore();

  const [mode, setMode] = useState<'signin' | 'signup'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        <View style={styles.hero}>
          <NemoCharacter
            state="happy"
            presentation="onboarding"
            message="Understand your money. Make better decisions. Build healthier financial habits with Nemo."
          />
        </View>

        <Card style={styles.card}>
          <View style={styles.modeRow}>
            <Pressable
              onPress={() => {
                setMode('signup');
                setError(null);
              }}
              style={[
                styles.modePill,
                {
                  backgroundColor:
                    mode === 'signup' ? theme.colors.primaryTint : 'transparent',
                  borderColor:
                    mode === 'signup' ? theme.colors.primary : theme.colors.border,
                },
              ]}
            >
              <Text
                style={[
                  theme.typography.bodyMedium,
                  {
                    color:
                      mode === 'signup' ? theme.colors.primary : theme.colors.textSecondary,
                  },
                ]}
              >
                Create account
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setMode('signin');
                setError(null);
              }}
              style={[
                styles.modePill,
                {
                  backgroundColor:
                    mode === 'signin' ? theme.colors.primaryTint : 'transparent',
                  borderColor:
                    mode === 'signin' ? theme.colors.primary : theme.colors.border,
                },
              ]}
            >
              <Text
                style={[
                  theme.typography.bodyMedium,
                  {
                    color:
                      mode === 'signin' ? theme.colors.primary : theme.colors.textSecondary,
                  },
                ]}
              >
                Sign in
              </Text>
            </Pressable>
          </View>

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
                style={{ marginTop: 10 }}
              />
            </View>
          ) : null}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: {
    padding: 20,
    paddingTop: 36,
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
    gap: 20,
  },
  hero: {
    alignItems: 'center',
  },
  card: {
    gap: 12,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modePill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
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
