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
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { triggerCalmHaptic } from './src/components/DesignPrimitives';
import { QuickActionsModal } from './src/components/QuickActionsModal';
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
    activeTab,
    setActiveTab,
  } = useNemoStore();
  const [quickOpen, setQuickOpen] = useState(false);

  const themeMode = workspace?.profile.themePreference ?? 'light';
  const reducedMotion = workspace?.profile.reducedMotionOverride ?? false;

  return (
    <ThemeProvider mode={themeMode} reducedMotion={reducedMotion}>
      <ShellContent
        isHydrating={isHydrating}
        hasSession={Boolean(session && workspace)}
        onboardingCompleted={Boolean(workspace?.onboarding.isCompleted)}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        quickOpen={quickOpen}
        setQuickOpen={setQuickOpen}
      />
    </ThemeProvider>
  );
}

function ShellContent({
  isHydrating,
  hasSession,
  onboardingCompleted,
  activeTab,
  setActiveTab,
  quickOpen,
  setQuickOpen,
}: {
  isHydrating: boolean;
  hasSession: boolean;
  onboardingCompleted: boolean;
  activeTab: PrimaryTab;
  setActiveTab: (tab: PrimaryTab) => void;
  quickOpen: boolean;
  setQuickOpen: (open: boolean) => void;
}) {
  const { theme, isDark, reducedMotion } = useTheme();
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reducedMotion) {
      fadeAnim.setValue(1);
      return;
    }
    fadeAnim.setValue(0.86);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [activeTab, reducedMotion, fadeAnim]);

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
        <AuthScreen />
      </SafeAreaView>
    );
  }

  if (!onboardingCompleted) {
    return (
      <SafeAreaView style={[styles.flex, { backgroundColor: theme.colors.background }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <OnboardingScreen />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: theme.colors.background }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <Animated.View style={[styles.flex, { opacity: fadeAnim }]}>
        {activeTab === 'Home' && <HomeScreen onOpenQuickActions={() => setQuickOpen(true)} />}
        {activeTab === 'Activity' && <ActivityScreen />}
        {activeTab === 'Plan' && <PlanScreen />}
        {activeTab === 'Nemo' && <NemoScreen />}
        {activeTab === 'Profile' && <ProfileScreen />}
      </Animated.View>

      {/* Persistent Quick Actions Floating Button (hidden on Nemo composer screen to keep typing uncluttered) */}
      {activeTab !== 'Nemo' ? (
        <Pressable
          onPress={() => {
            triggerCalmHaptic('light');
            setQuickOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Quick actions: Add income, Add expense, Ask Nemo"
          style={[
            styles.fab,
            theme.shadows.floating,
            { backgroundColor: theme.colors.primary },
          ]}
        >
          <Ionicons name="add" size={26} color={theme.colors.primaryText} />
        </Pressable>
      ) : null}

      {/* 5-Tab Bottom Navigation */}
      <View
        style={[
          styles.tabBar,
          {
            backgroundColor: theme.colors.tabBarBg,
            borderTopColor: theme.colors.border,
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
              style={styles.tabItem}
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

      <QuickActionsModal visible={quickOpen} onClose={() => setQuickOpen(false)} />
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
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 6,
    paddingBottom: 8,
    minHeight: 62,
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
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 78,
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
