import {
  Inter_500Medium,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StateBanner, triggerCalmHaptic } from './src/components/DesignPrimitives';
import { QuickActionsModal, QuickMode } from './src/components/QuickActionsModal';
import { SimulationWorkspaceModal } from './src/components/SimulationWorkspaceModal';
import { ActivityScreen } from './src/screens/ActivityScreen';
import { AuthScreen } from './src/screens/AuthScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { NemoScreen } from './src/screens/NemoScreen';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import { PlanScreen } from './src/screens/PlanScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { NemoStoreProvider, useNemoStore } from './src/store/NemoStoreContext';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { PrimaryTab } from './src/types/domain';

const TABS: Array<{
  key: PrimaryTab;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}> = [
  { key: 'Home', label: 'Home', icon: 'home-outline', activeIcon: 'home' },
  { key: 'Activity', label: 'Activity', icon: 'receipt-outline', activeIcon: 'receipt' },
  { key: 'Plan', label: 'Plan', icon: 'pie-chart-outline', activeIcon: 'pie-chart' },
  { key: 'Nemo', label: 'Nemo', icon: 'sparkles-outline', activeIcon: 'sparkles' },
  { key: 'Profile', label: 'Profile', icon: 'person-outline', activeIcon: 'person' },
];

function NemoShell() {
  const {
    isHydrating,
    session,
    workspace,
    workspaceSnapshotStatus,
    lastSuccessfulSyncAt,
    syncError,
    clearSyncError,
    retrySupabaseSync,
    signOut,
    activeTab,
    setActiveTab,
  } = useNemoStore();
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickMode, setQuickMode] = useState<QuickMode>('menu');

  const openQuickModal = (mode: QuickMode = 'menu') => {
    setQuickMode(mode);
    setQuickOpen(true);
  };

  const themeMode = workspace?.profile.themePreference ?? 'light';
  const reducedMotion = workspace?.profile.reducedMotionOverride ?? false;

  return (
    <ThemeProvider mode={themeMode} reducedMotion={reducedMotion}>
      <ShellContent
        isHydrating={isHydrating}
        hasSession={Boolean(session)}
        hasWorkspace={Boolean(workspace)}
        onboardingCompleted={Boolean(workspace?.onboarding.isCompleted)}
        workspaceSnapshotStatus={workspaceSnapshotStatus ?? 'unavailable'}
        lastSuccessfulSyncAt={lastSuccessfulSyncAt ?? null}
        syncError={syncError}
        onClearSyncError={clearSyncError}
        onRetrySync={retrySupabaseSync}
        onSignOut={signOut}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        quickOpen={quickOpen}
        quickMode={quickMode}
        onOpenQuick={openQuickModal}
        onCloseQuick={() => setQuickOpen(false)}
      />
    </ThemeProvider>
  );
}

function ShellContent({
  isHydrating,
  hasSession,
  hasWorkspace,
  onboardingCompleted,
  workspaceSnapshotStatus,
  lastSuccessfulSyncAt,
  syncError,
  onClearSyncError,
  onRetrySync,
  onSignOut,
  activeTab,
  setActiveTab,
  quickOpen,
  quickMode,
  onOpenQuick,
  onCloseQuick,
}: {
  isHydrating: boolean;
  hasSession: boolean;
  hasWorkspace: boolean;
  onboardingCompleted: boolean;
  workspaceSnapshotStatus: 'unavailable' | 'synchronized' | 'cached_offline';
  lastSuccessfulSyncAt: string | null;
  syncError: string | null;
  onClearSyncError: () => void;
  onRetrySync: () => void;
  onSignOut: () => void;
  activeTab: PrimaryTab;
  setActiveTab: (tab: PrimaryTab) => void;
  quickOpen: boolean;
  quickMode: QuickMode;
  onOpenQuick: (mode?: QuickMode) => void;
  onCloseQuick: () => void;
}) {
  const { theme, isDark, reducedMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const slideAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reducedMotion) {
      fadeAnim.setValue(1);
      slideAnim.setValue(0);
      return;
    }
    fadeAnim.setValue(0.88);
    slideAnim.setValue(4);
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: theme.motion.fast,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: theme.motion.fast,
        useNativeDriver: true,
      }),
    ]).start();
  }, [activeTab, reducedMotion, fadeAnim, slideAnim, theme.motion.fast]);

  if (isHydrating) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: theme.colors.background }]}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={[theme.typography.caption, { marginTop: 10 }]}>
          Loading Nemo...
        </Text>
      </SafeAreaView>
    );
  }

  if (!hasSession) {
    return (
      <SafeAreaView style={[styles.flex, { backgroundColor: theme.colors.background }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        {syncError ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
            <StateBanner
              kind="error"
              title="Sync error"
              message={syncError}
              actionLabel="Dismiss"
              onAction={onClearSyncError}
            />
          </View>
        ) : null}
        <AuthScreen />
      </SafeAreaView>
    );
  }

  if (!hasWorkspace) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: theme.colors.background, padding: 20 }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <StateBanner
          kind="error"
          title="Could not load your financial workspace"
          message={syncError ?? 'Unable to connect to Supabase. Please check your network and retry.'}
          actionLabel="Retry Sync"
          onAction={onRetrySync}
        />
        <Pressable onPress={onSignOut} style={{ marginTop: 12 }}>
          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '600' }]}>
            Sign out
          </Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  if (!onboardingCompleted) {
    return (
      <SafeAreaView style={[styles.flex, { backgroundColor: theme.colors.background }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        {syncError ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
            <StateBanner
              kind="error"
              title="Could not save onboarding step"
              message={syncError}
              actionLabel="Dismiss"
              onAction={onClearSyncError}
            />
          </View>
        ) : null}
        <OnboardingScreen />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: theme.colors.background }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {syncError ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
          <StateBanner
            kind="error"
            title="Supabase sync failed"
            message={syncError}
            actionLabel="Dismiss"
            onAction={onClearSyncError}
          />
        </View>
      ) : null}

      {workspaceSnapshotStatus === 'cached_offline' ? (
        <View style={[styles.cachedSnapshotStrip, { backgroundColor: theme.colors.attentionBg, borderColor: theme.colors.attentionAccent }]}>
          <Ionicons name="cloud-offline-outline" size={16} color={theme.colors.attentionText} />
          <Text style={[theme.typography.caption, { color: theme.colors.attentionText, flex: 1 }]}>
            Offline snapshot — last synced {lastSuccessfulSyncAt ? new Date(lastSuccessfulSyncAt).toLocaleString() : 'previously'}.
          </Text>
        </View>
      ) : null}

      <Animated.View
        style={[
          styles.flex,
          { opacity: fadeAnim, transform: [{ translateY: slideAnim }] },
        ]}
      >
        {activeTab === 'Home' && <HomeScreen onOpenQuickActions={onOpenQuick} />}
        {activeTab === 'Activity' && <ActivityScreen />}
        {activeTab === 'Plan' && <PlanScreen />}
        {activeTab === 'Nemo' && <NemoScreen />}
        {activeTab === 'Profile' && <ProfileScreen />}
      </Animated.View>

      {/* Contextual Add pill on Activity only; Plan uses section-scoped create buttons; Home uses QuickActionGrid */}
      {activeTab === 'Activity' ? (
        <Pressable
          onPress={() => {
            triggerCalmHaptic('light');
            onOpenQuick('menu');
          }}
          accessibilityRole="button"
          accessibilityLabel="Add transaction"
          style={[
            styles.contextualFab,
            theme.shadows.floating,
            {
              backgroundColor: theme.colors.primary,
              bottom: 76 + Math.max(0, insets.bottom - 8),
            },
          ]}
        >
          <Ionicons name="add" size={20} color={theme.colors.primaryText} />
          <Text
            style={[
              theme.typography.bodyMedium,
              { color: theme.colors.primaryText, fontWeight: '600', fontSize: 14 },
            ]}
          >
            Add
          </Text>
        </Pressable>
      ) : null}

      {/* 5-Tab Bottom Navigation */}
      <View
        style={[
          styles.tabBar,
          {
            backgroundColor: theme.colors.tabBarBg,
            borderColor: theme.colors.border,
          },
        ]}
      >
        {TABS.map((tab) => {
          const focused = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => {
                triggerCalmHaptic('light');
                setActiveTab(tab.key);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={tab.label}
              style={[
                styles.tabItem,
                focused && {
                  backgroundColor: theme.colors.primaryTint,
                  borderRadius: 20,
                },
              ]}
            >
              <Ionicons
                name={focused ? tab.activeIcon : tab.icon}
                size={22}
                color={focused ? theme.colors.primary : theme.colors.textMuted}
              />
              <Text
                style={[
                  styles.tabLabel,
                  {
                    color: focused ? theme.colors.primary : theme.colors.textMuted,
                    fontWeight: focused ? '700' : '500',
                  },
                ]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <QuickActionsModal visible={quickOpen} initialMode={quickMode} onClose={onCloseQuick} />
      <SimulationWorkspaceModal />
    </SafeAreaView>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    Inter_500Medium,
    Inter_700Bold,
  });

  if (!fontsLoaded) {
    return (
      <View style={[styles.center, { backgroundColor: '#F7F8F4' }]}>
        <ActivityIndicator size="large" color="#268C80" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <NemoStoreProvider>
        <NemoShell />
      </NemoStoreProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cachedSnapshotStrip: {
    marginHorizontal: 12,
    marginTop: 6,
    marginBottom: 4,
    minHeight: 34,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: 14,
    marginBottom: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 28,
    borderWidth: 1,
    shadowColor: '#142322',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 48,
  },
  tabLabel: {
    fontSize: 11,
  },
  contextualFab: {
    position: 'absolute',
    right: 20,
    bottom: 76,
    height: 48,
    paddingHorizontal: 18,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
});
