import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { darkTheme, lightTheme, ThemeTokens } from './tokens';

interface ThemeContextValue {
  theme: ThemeTokens;
  isDark: boolean;
  reducedMotion: boolean;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: lightTheme,
  isDark: false,
  reducedMotion: false,
});

export function ThemeProvider({
  mode = 'light',
  reducedMotion = false,
  children,
}: {
  mode?: 'light' | 'dark';
  reducedMotion?: boolean;
  children: React.ReactNode;
}) {
  const [osReducedMotion, setOsReducedMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((enabled) => setOsReducedMotion(Boolean(enabled)))
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      setOsReducedMotion(Boolean(enabled));
    });
    return () => {
      sub?.remove?.();
    };
  }, []);

  const effectiveReducedMotion = reducedMotion || osReducedMotion;

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme: mode === 'dark' ? darkTheme : lightTheme,
      isDark: mode === 'dark',
      reducedMotion: effectiveReducedMotion,
    }),
    [mode, effectiveReducedMotion],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
